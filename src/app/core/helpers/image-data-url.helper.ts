import { environment } from '../../../environments/environment';

const dataUrlCache = new Map<string, string>();

function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string) || null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { mode: 'cors', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Convierte una URL de imagen externa a `data:` URL en base64.
 * Primero intenta fetch CORS directo y, si falla (p. ej. cabeceras CORS duplicadas o 504),
 * usa el proxy del backend (`/system/image-proxy`).
 * Devuelve `null` si la imagen no se pudo cargar para evitar que `html-to-image` aborte la exportación.
 */
export async function fetchImageAsDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('/')) {
    return url;
  }

  const cached = dataUrlCache.get(url);
  if (cached) return cached;

  // 1. Intento directo CORS
  try {
    const res = await fetchWithTimeout(url, 5000);
    if (res.ok) {
      const dataUrl = await blobToDataUrl(await res.blob());
      if (dataUrl) {
        dataUrlCache.set(url, dataUrl);
        return dataUrl;
      }
    }
  } catch {
    // Continuar al proxy del backend
  }

  // 2. Fallback a través del proxy del backend
  try {
    const proxyUrl = `${environment.apiUrl}/system/image-proxy?url=${encodeURIComponent(url)}`;
    const res = await fetchWithTimeout(proxyUrl, 8000);
    if (res.ok) {
      const dataUrl = await blobToDataUrl(await res.blob());
      if (dataUrl) {
        dataUrlCache.set(url, dataUrl);
        return dataUrl;
      }
    }
  } catch {
    // Ignorar fallo de red
  }

  return null;
}

export function blobOrFileToDataUrl(blob: Blob): Promise<string | null> {
  return blobToDataUrl(blob);
}

/**
 * Carga un elemento HTMLImageElement esperando a que termine de decodificar.
 */
export function loadHtmlImage(src: string, timeoutMs = 6000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.onload = async () => {
      if (typeof img.decode === 'function') {
        try {
          await img.decode();
        } catch {
          // Algunos navegadores lanzan decode() aunque la imagen ya esté lista
        }
      }
      finish(img.naturalWidth > 0 ? img : null);
    };
    img.onerror = () => finish(null);
    img.src = src;
  });
}

export interface ComposeStoryBackgroundOptions {
  bgSource: string;
  overlayDataUrl: string;
  width: number;
  height: number;
  scrimAlpha?: number;
  gradientTopAlpha?: number;
  gradientMidAlpha?: number;
  gradientBottomAlpha?: number;
}

/**
 * Compone la foto de fondo con `object-fit: cover` + viñeta de contraste + overlay transparente
 * directamente en un Canvas 2D nativo. Evita que el `<foreignObject>` SVG de `html-to-image`
 * descarte fotos grandes o de cámara en iOS Safari / Android Chrome.
 */
export async function composeStoryWithBackground(
  options: ComposeStoryBackgroundOptions
): Promise<string | null> {
  const {
    bgSource,
    overlayDataUrl,
    width,
    height,
    scrimAlpha = 0.3,
    gradientTopAlpha = 0.45,
    gradientMidAlpha = 0.1,
    gradientBottomAlpha = 0.65,
  } = options;

  const [bgImg, overlayImg] = await Promise.all([
    loadHtmlImage(bgSource),
    loadHtmlImage(overlayDataUrl),
  ]);

  if (!bgImg || !overlayImg) {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 1. Fondo base oscuro
  ctx.fillStyle = '#0C0A09';
  ctx.fillRect(0, 0, width, height);

  // 2. Foto de fondo con recorte exacto tipo CSS `object-fit: cover`
  const imgW = bgImg.naturalWidth || width;
  const imgH = bgImg.naturalHeight || height;
  const canvasRatio = width / height;
  const imgRatio = imgW / imgH;

  let sx = 0;
  let sy = 0;
  let sw = imgW;
  let sh = imgH;

  if (imgRatio > canvasRatio) {
    sw = imgH * canvasRatio;
    sx = (imgW - sw) / 2;
  } else {
    sh = imgW / canvasRatio;
    sy = (imgH - sh) / 2;
  }

  ctx.drawImage(bgImg, sx, sy, sw, sh, 0, 0, width, height);

  // 3. Capa uniforme de oscurecimiento para legibilidad
  if (scrimAlpha > 0) {
    ctx.fillStyle = `rgba(0, 0, 0, ${scrimAlpha})`;
    ctx.fillRect(0, 0, width, height);
  }

  // 4. Degradado vertical de contraste (equivalente a bg-gradient-to-b)
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, `rgba(0, 0, 0, ${gradientTopAlpha})`);
  grad.addColorStop(0.5, `rgba(0, 0, 0, ${gradientMidAlpha})`);
  grad.addColorStop(1, `rgba(0, 0, 0, ${gradientBottomAlpha})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // 5. Overlay (Body Map / Anillo de Macros + branding)
  ctx.drawImage(overlayImg, 0, 0, width, height);

  try {
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}
