/**
 * Utilidades para detectar URLs de YouTube (watch, youtu.be, shorts, embed),
 * obtener su miniatura oficial y construir la URL embebida (`/embed/...`).
 */
export function extractYouTubeId(url?: string | null): string | null {
  if (!url) return null;
  const raw = String(url).trim();
  const patterns = [
    /(?:youtube\.com\/watch\?(?:.*&)?v=)([a-zA-Z0-9_-]{11})/i,
    /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/i,
    /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/i,
    /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/i,
  ];
  for (const rx of patterns) {
    const m = raw.match(rx);
    if (m?.[1]) return m[1];
  }
  return null;
}

export function isYouTubeUrl(url?: string | null): boolean {
  return !!extractYouTubeId(url);
}

export function getYouTubeThumbnailUrl(url?: string | null): string | null {
  const id = extractYouTubeId(url);
  return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : null;
}

export function getYouTubeEmbedUrl(url?: string | null): string | null {
  const id = extractYouTubeId(url);
  if (!id) return null;
  const origin = typeof window !== 'undefined' && window.location?.origin ? `&origin=${encodeURIComponent(window.location.origin)}` : '';
  return `https://www.youtube.com/embed/${id}?rel=0&playsinline=1${origin}`;
}
