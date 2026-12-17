export const SHELL_CACHE = 'kando-shell-v3';

/**
 * Registers the offline shell in production builds and caches every asset that
 * was loaded for this first visit. After that, reloads work without a network.
 * This is best-effort and never blocks the app.
 */
export function registerOfflineSupport(): void {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  window.addEventListener('load', () => {
    void primeOfflineShell();
  });
}

async function primeOfflineShell(): Promise<void> {
  try {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    if (document.fonts?.ready) await document.fonts.ready;

    const cache = await caches.open(SHELL_CACHE);
    const urls = new Set<string>([
      '/',
      '/index.html',
      '/favicon.svg',
      '/manifest.webmanifest',
      '/icons/icon-192.png',
      '/icons/icon-512.png',
      '/icons/icon-maskable-512.png',
    ]);
    for (const entry of performance.getEntriesByType('resource')) {
      try {
        const url = new URL(entry.name);
        // Never cache API calls (sync, events, admin, auth) in the offline shell.
        if (url.origin === window.location.origin && !url.pathname.startsWith('/api/')) {
          urls.add(`${url.pathname}${url.search}`);
        }
      } catch {
        // Ignore unparseable resource entries.
      }
    }
    await Promise.allSettled(Array.from(urls, (url) => cache.add(url)));
  } catch {
    // Offline caching is an enhancement; the app still works without it.
  }
}
