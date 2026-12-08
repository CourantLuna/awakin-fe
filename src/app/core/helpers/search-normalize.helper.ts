/**
 * Normaliza texto para búsquedas tolerantes a mayúsculas, acentos y signos de puntuación.
 * Ej: "Plátano (maduro), al horno" -> "platano maduro al horno"
 */
export function normalizeSearchText(value: string | null | undefined): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Comprueba si `haystack` coincide con `query` ignorando acentos, mayúsculas y puntuación.
 * Si la búsqueda tiene varias palabras, verifica que todas las palabras relevantes coincidan
 * en cualquier orden (ignorando conectores cortos si hay palabras > 3 letras).
 */
export function matchesNormalizedSearch(
  haystack: string | null | undefined,
  query: string | null | undefined
): boolean {
  const qNorm = normalizeSearchText(query);
  if (!qNorm) return true;
  const hNorm = normalizeSearchText(haystack);
  if (!hNorm) return false;
  if (hNorm.includes(qNorm)) return true;

  const words = qNorm.split(' ').filter(Boolean);
  const longWords = words.filter((w) => w.length > 3);
  const tokens = longWords.length > 0 ? longWords : words;
  return tokens.every((tok) => hNorm.includes(tok));
}
