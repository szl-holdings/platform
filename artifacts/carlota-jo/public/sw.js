const CACHE_VERSION = 'carlota-v1';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const API_CACHE = `${CACHE_VERSION}-api`;

function isStaticAsset(url) {
  return /\.(js|css|woff2?|png|jpg|jpeg|svg|ico|webp|json)$/.test(url) && !url.includes('/api/');
}

function isApiRequest(url) {
  return url.includes('/api/');
}

// Account data must never pass through Cache Storage, even after an offline
// restart with entries written by an older worker on this origin.
function isSensitivePath(url) {
  try {
    const path = decodeURIComponent(new URL(url).pathname).replace(/\/+/g, '/');
    return /\/api\/(?:billing|auth|csrf-token)(?:\/|$)/i.test(path);
  } catch {
    return true;
  }
}

function hasNoStore(message) {
  return /(?:^|,)\s*no-store\s*(?:,|$)/i.test(message.headers.get('cache-control') || '');
}

function mayCache(response) {
  return response && !hasNoStore(response) && (!response.url || !isSensitivePath(response.url));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([caches.open(STATIC_CACHE), caches.open(API_CACHE)]).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !k.startsWith(CACHE_VERSION)).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  // Origin check: reject messages from clients outside our origin.
  const sourceUrl = event.source && event.source.url;
  if (sourceUrl) {
    try {
      if (new URL(sourceUrl).origin !== self.location.origin) return;
    } catch (_e) {
      return;
    }
  }
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = request.url;
  if (
    request.cache === 'no-store' ||
    request.headers.has('authorization') ||
    hasNoStore(request) ||
    isSensitivePath(url)
  ) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }
  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }
  if (isApiRequest(url)) {
    event.respondWith(networkFirst(request, API_CACHE));
    return;
  }
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch {
    return;
  }
  const title = payload.title || 'Carlota Jo Consulting';
  const options = {
    body: payload.body || '',
    icon: payload.icon || '/favicon.svg',
    badge: payload.badge || '/favicon.svg',
    tag: payload.tag || 'carlota-alert',
    data: payload.data || {},
    requireInteraction: false,
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const actionUrl = event.notification.data?.actionUrl || '/carlota-jo/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) client.navigate(actionUrl);
          return;
        }
      }
      return clients.openWindow(actionUrl);
    }),
  );
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (mayCache(cached)) return cached;
  try {
    const r = await fetch(request);
    if (r.ok && mayCache(r)) cache.put(request, r.clone());
    return r;
  } catch {
    return new Response('', { status: 503 });
  }
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const r = await fetch(request);
    if (r.ok && mayCache(r)) cache.put(request, r.clone());
    return r;
  } catch {
    const cached = await cache.match(request);
    return (
      (mayCache(cached) && cached) ||
      new Response(JSON.stringify({ error: 'offline' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      })
    );
  }
}
