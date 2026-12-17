const SHELL_CACHE = 'kando-shell-v3';
const MATCH_OPTIONS = { ignoreVary: true };

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // API calls (sync, events, admin, auth) always go to the network: never
  // answer them from the shell cache or cache their responses.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;
  event.respondWith(handleRequest(request));
});

async function handleRequest(request) {
  const cache = await caches.open(SHELL_CACHE);

  if (request.mode === 'navigate') {
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        cache.put('/index.html', response.clone()).catch(() => {});
      }
      return response;
    } catch {
      const cached =
        (await cache.match('/index.html', MATCH_OPTIONS)) ||
        (await cache.match('/', MATCH_OPTIONS));
      return cached || Response.error();
    }
  }

  const cached = await cache.match(request, MATCH_OPTIONS);
  if (cached) {
    // Refresh quietly when online, but answer instantly from the cache.
    fetch(request)
      .then((response) => {
        if (response && response.ok) return cache.put(request, response);
        return undefined;
      })
      .catch(() => {});
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return Response.error();
  }
}
