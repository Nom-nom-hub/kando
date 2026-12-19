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

// Web push: payloads are small JSON objects { title, body, url, tag, type }.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Kando';
  const options = {
    body: typeof data.body === 'string' ? data.body : 'You have a new notification.',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: typeof data.tag === 'string' ? data.tag : undefined,
    data: { url: typeof data.url === 'string' ? data.url : '/', type: data.type || '' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ('focus' in client) {
          if (client.navigate) client.navigate(target).catch(() => {});
          return client.focus();
        }
      }
      return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
    }),
  );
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
