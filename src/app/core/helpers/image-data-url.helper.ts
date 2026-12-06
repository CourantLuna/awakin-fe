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
