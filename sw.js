// Cache only public application shell files, scoped to this installation.
const PREFIX = 'nexus-shell:' + self.registration.scope + ':';
const CACHE = PREFIX + '1';
const FILES = ['./', 'index.html', 'manifest.json', 'ikona-192.png', 'ikona-512.png',
  'ikona-maskable.png', 'mobil/', 'mobil/index.html', 'mobil2/', 'mobil2/index.html']
  .map(path => new URL(path, self.registration.scope).href);

function fetchShell(url) {
  return fetch(url, { credentials: 'omit', redirect: 'error', cache: 'no-store' });
}

function cacheable(response) {
  return response.ok && !response.redirected &&
    !/\b(private|no-store)\b/i.test(response.headers.get('Cache-Control') || '') &&
    !(response.headers.get('Vary') || '').split(',').some(
      value => /^(\*|cookie|authorization)$/i.test(value.trim())
    );
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(async url => {
      const response = await fetchShell(url);
      if (cacheable(response)) await cache.put(url, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key === 'nexus-v17' || key === 'nexus-static-v18' ||
      (key.startsWith(PREFIX) && key !== CACHE)).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !FILES.includes(request.url) ||
      request.headers.has('Authorization') || request.headers.has('Range')) return;

  event.respondWith((async () => {
    try {
      const response = await fetchShell(request.url);
      try {
        const cache = await caches.open(CACHE);
        if (cacheable(response)) await cache.put(request.url, response.clone());
        else if (response.ok || response.status === 404 || response.status === 410) await cache.delete(request.url);
      } catch {
        // Storage limits must not prevent online navigation.
      }
      return response;
    } catch {
      return (await caches.match(request.url, { cacheName: CACHE })) || Response.error();
    }
  })());
});
