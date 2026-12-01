let installed = false;

function extractInitials(label: string): string {
  const clean = (label || '')
    .replace(/^@+/, '')
    .replace(/[^a-zA-ZÀ-ÿ0-9\s]/g, ' ')
    .trim();
  if (!clean) return 'A';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function buildInitialsAvatarSvg(initials: string): string {
  const safe = initials.replace(/[<>&"']/g, '') || 'A';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="#1c1917"/><text x="50%" y="53%" dominant-baseline="middle" text-anchor="middle" fill="#fafaf9" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="30" font-weight="800">${safe}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

/**
 * Instala un manejador global de errores en <img> para avatares (Google OAuth, Supabase avatars, etc.)
 * de modo que si una foto falla por 429/403/expiración se reemplace automáticamente por un avatar
 * limpio con las iniciales del usuario en lugar del ícono roto del navegador.
 */
export function installGlobalAvatarFallback(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  document.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) return;
      if (target.dataset['avatarFallbackApplied'] === '1') return;

      const src = (target.currentSrc || target.getAttribute('src') || '').toLowerCase();
      if (!src || src.startsWith('data:')) return;

      const looksLikeAvatar =
        src.includes('googleusercontent.com') ||
        src.includes('ggpht.com') ||
        src.includes('/avatars/') ||
        src.includes('pravatar.cc') ||
        target.classList.contains('rounded-full');

      if (!looksLikeAvatar) return;

      target.dataset['avatarFallbackApplied'] = '1';
      const label = target.alt || target.title || target.closest('[title]')?.getAttribute('title') || 'A';
      target.src = buildInitialsAvatarSvg(extractInitials(label));
    },
    true
  );
}
