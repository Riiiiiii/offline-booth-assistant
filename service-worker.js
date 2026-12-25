const CACHE_PREFIX = 'offline-booth-assistant-' + self.registration.scope + '-';
const CACHE_NAME = `${CACHE_PREFIX}pwa-v2`;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest?v=booth-1',
  './icons/apple-touch-icon.png?v=booth-1',
  './icons/icon-192.png?v=booth-1',
  './icons/icon-512.png?v=booth-1',
  './icons/icon-maskable-512.png?v=booth-1'
];
const INDEX_PATH = new URL('./index.html', self.registration.scope).pathname;
const ROOT_PATH = new URL('./', self.registration.scope).pathname;
const APP_SHELL_PATHS = new Set(
  APP_SHELL.map(path => new URL(path, self.registration.scope).pathname)
);

async function precacheAll() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(APP_SHELL.map(async (url) => {
    const req = new Request(url, { cache: 'reload' });
    const res = await fetch(req);
    if (!res.ok) throw new Error('Failed to cache ' + url);
    await cache.put(url, res.clone());
  }));
}

async function verifyCache(repair) {
  const cache = await caches.open(CACHE_NAME);
  let missing = [];
  for (const url of APP_SHELL) {
    const hit = (await cache.match(url)) || (await cache.match(url, { ignoreSearch: true }));
    if (!hit) missing.push(url);
  }
  if (missing.length > 0 && repair) {
    await Promise.all(missing.map(async (url) => {
      const res = await fetch(new Request(url, { cache: 'reload' }));
      if (!res.ok) throw new Error('Repair failed: ' + url);
      await cache.put(url, res.clone());
    }));
    missing = [];
    for (const url of APP_SHELL) {
      const hit = (await cache.match(url)) || (await cache.match(url, { ignoreSearch: true }));
      if (!hit) missing.push(url);
    }
  }
  return missing.length === 0;
}

self.addEventListener('install', event => {
  event.waitUntil(
    precacheAll()
      .catch(() => caches.open(CACHE_NAME).then(c => c.addAll(APP_SHELL)))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type === 'check-offline') {
    const port = event.ports && event.ports[0];
    event.waitUntil(
      verifyCache(Boolean(data.repair))
        .then(ok => { if (port) port.postMessage(ok); })
        .catch(() => { if (port) port.postMessage(false); })
    );
  }
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    if (url.pathname !== INDEX_PATH && url.pathname !== ROOT_PATH) return;
    event.respondWith(
      fetch(request)
        .then(async response => {
          if (response.ok) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(request, response.clone());
            await cache.put('./index.html', response.clone());
          }
          return response;
        })
        .catch(async () =>
          (await caches.match(request)) ||
          (await caches.match('./index.html')) ||
          (await caches.match('./')) ||
          caches.match(request, { ignoreSearch: true })
        )
    );
    return;
  }

  if (!APP_SHELL_PATHS.has(url.pathname)) return;

  event.respondWith(
    caches.match(request).then(async cached => {
      if (cached) return cached;
      const fallback = await caches.match(request, { ignoreSearch: true });
      if (fallback) return fallback;
      return fetch(request).then(async response => {
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      });
    })
  );
});
