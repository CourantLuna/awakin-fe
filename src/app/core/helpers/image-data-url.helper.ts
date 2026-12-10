import * as htmlToImage from 'html-to-image';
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

function nextAnimationFrames(count = 2): Promise<void> {
  return new Promise((resolve) => {
    let remaining = count;
    const step = () => {
      remaining -= 1;
      if (remaining <= 0) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

async function fetchAnyUrlAsInlineDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:')) return url;

  const cached = dataUrlCache.get(url);
  if (cached) return cached;

  // Para assets locales (/icons/...) y blob: URLs hacemos fetch directo y los convertimos a data: URL real
  if (url.startsWith('/') || url.startsWith('blob:')) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const dataUrl = await blobToDataUrl(await res.blob());
        if (dataUrl) {
          dataUrlCache.set(url, dataUrl);
          return dataUrl;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  return fetchImageAsDataUrl(url);
}

async function downscaleDataUrlIfOversized(
  dataUrl: string,
  maxDimension = 1440
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/') || dataUrl.startsWith('data:image/svg')) {
    return dataUrl;
  }
  const img = await loadHtmlImage(dataUrl, 4000);
  if (!img) return dataUrl;

  const w = img.naturalWidth || 0;
  const h = img.naturalHeight || 0;
  if (w <= maxDimension && h <= maxDimension) {
    return dataUrl;
  }

  const scale = maxDimension / Math.max(w, h);
  const targetW = Math.max(1, Math.round(w * scale));
  const targetH = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  ctx.drawImage(img, 0, 0, targetW, targetH);
  try {
    const isPng = dataUrl.startsWith('data:image/png');
    return isPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
  } catch {
    return dataUrl;
  }
}

async function waitForImgDecoded(img: HTMLImageElement, timeoutMs = 3500): Promise<void> {
  if (!img.getAttribute('src')) return;
  if (!img.complete || img.naturalWidth === 0) {
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        img.removeEventListener('load', finish);
        img.removeEventListener('error', finish);
        resolve();
      };
      const timer = setTimeout(finish, timeoutMs);
      img.addEventListener('load', finish, { once: true });
      img.addEventListener('error', finish, { once: true });
    });
  }
  if (typeof img.decode === 'function') {
    try {
      await Promise.race([
        img.decode(),
        new Promise<void>((resolve) => setTimeout(resolve, 1500)),
      ]);
    } catch {
      // Ignorar si decode() falla tras haber cargado
    }
  }
}

export interface CaptureStoryPngOptions {
  pixelRatio?: number;
  quality?: number;
  backgroundColor?: string;
  maxImageDimension?: number;
}

/**
 * Captura un contenedor de historia como PNG garantizando que TODAS las fotos de fondo,
 * avatares y logos (remotos, locales o blob:) estén inlineados en base64, redimensionados
 * a un tamaño seguro para WebKit/Safari (<foreignObject>) y completamente decodificados
 * antes de exportar — evitando que la primera exportación salga sin la foto de fondo.
 */
export async function captureStoryNodeAsPng(
  node: HTMLElement,
  options: CaptureStoryPngOptions = {}
): Promise<string> {
  const {
    pixelRatio = 3,
    quality = 0.95,
    backgroundColor = '#0C0A09',
    maxImageDimension = 1440,
  } = options;

  // 1. Dejar que Angular pinte cualquier cambio de señal previo
  await nextAnimationFrames(2);

  const imgRestorers: Array<() => void> = [];
  const bgRestorers: Array<() => void> = [];

  try {
    // 2. Inlinear y redimensionar (si es foto gigante de cámara) todos los <img> del nodo
    const imgs = Array.from(node.querySelectorAll('img'));
    await Promise.all(
      imgs.map(async (img) => {
        const rawSrc = img.getAttribute('src') || img.currentSrc || '';
        if (!rawSrc) return;

        let inlineUrl = rawSrc;
        if (!rawSrc.startsWith('data:')) {
          const fetched = await fetchAnyUrlAsInlineDataUrl(rawSrc);
          if (fetched) inlineUrl = fetched;
        }

        if (inlineUrl.startsWith('data:image/')) {
          inlineUrl = await downscaleDataUrlIfOversized(inlineUrl, maxImageDimension);
        }

        if (inlineUrl !== rawSrc) {
          const prevSrc = img.getAttribute('src');
          const prevCrossOrigin = img.getAttribute('crossorigin');
          img.removeAttribute('crossorigin');
          img.setAttribute('src', inlineUrl);
          imgRestorers.push(() => {
            if (prevCrossOrigin !== null) img.setAttribute('crossorigin', prevCrossOrigin);
            if (prevSrc !== null) img.setAttribute('src', prevSrc);
          });
        }

        await waitForImgDecoded(img);
      })
    );

    // 3. Inlinear cualquier CSS background-image: url(...) dentro del nodo (o en el propio nodo)
    const allEls = [node, ...Array.from(node.querySelectorAll<HTMLElement>('*'))];
    await Promise.all(
      allEls.map(async (el) => {
        const bg = el.style?.backgroundImage || '';
        const match = bg.match(/url\(["']?([^"')]+)["']?\)/i);
        if (!match) return;
        const rawUrl = match[1];
        if (!rawUrl || rawUrl.startsWith('data:')) return;
        let inlineUrl = await fetchAnyUrlAsInlineDataUrl(rawUrl);
        if (!inlineUrl) return;
        inlineUrl = await downscaleDataUrlIfOversized(inlineUrl, maxImageDimension);
        const prevBg = el.style.backgroundImage;
        el.style.backgroundImage = bg.replace(rawUrl, inlineUrl);
        bgRestorers.push(() => {
          el.style.backgroundImage = prevBg;
        });
      })
    );

    // 4. Esperar fuentes y pintura de los nuevos data: URLs en el DOM
    if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
      try {
        await Promise.race([
          (document as any).fonts.ready,
          new Promise<void>((resolve) => setTimeout(resolve, 1000)),
        ]);
      } catch {
        // Ignorar
      }
    }
    await nextAnimationFrames(2);

    const renderOptions = {
      quality,
      pixelRatio,
      cacheBust: false,
      backgroundColor,
    };

    // 5. Warm-up universal (soluciona WebKit/Safari, Chrome iOS CriOS, WebViews y primera pintura fría)
    try {
      await htmlToImage.toPng(node, renderOptions);
      await nextAnimationFrames(1);
    } catch {
      // Continuar al render definitivo
    }

    return await htmlToImage.toPng(node, renderOptions);
  } finally {
    // Restaurar atributos originales del DOM
    for (const restore of imgRestorers) {
      try {
        restore();
      } catch { }
    }
    for (const restore of bgRestorers) {
      try {
        restore();
      } catch { }
    }
  }
}
