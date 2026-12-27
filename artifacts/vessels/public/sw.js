const CACHE_VERSION = 'vessels-v1';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const API_CACHE = `${CACHE_VERSION}-api`;
const DASHBOARD_CACHE = `${CACHE_VERSION}-dashboard`;

const DASHBOARD_API_PATTERNS = [/\/api\/vessels\/(fleets|vessels|positions|alerts|events)/];

function isStaticAsset(url) {
  return /\.(js|css|woff2?|png|jpg|jpeg|svg|ico|webp|json)$/.test(url) && !url.includes('/api/');
}

function isDashboardApi(url) {
  return DASHBOARD_API_PATTERNS.some((p) => p.test(url));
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
    Promise.all([
      caches.open(STATIC_CACHE),
      caches.open(API_CACHE),
      caches.open(DASHBOARD_CACHE),
    ]).then(() => self.skipWaiting()),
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

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch {
    return;
  }
  const title = payload.title || 'Vessels Maritime Intelligence';
  const options = {
    body: payload.body || '',
    icon: payload.icon || '/favicon.svg',
    badge: payload.badge || '/favicon.svg',
    tag: payload.tag || 'vessels-alert',
    data: payload.data || {},
    requireInteraction: true,
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const actionUrl = event.notification.data?.actionUrl || '/vessels/';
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
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data?.type === 'CLEAR_CACHE') {
    caches.keys().then((keys) => keys.forEach((k) => caches.delete(k)));
  }
  if (event.data?.type === 'CLEAR_API_CACHE') {
    caches.delete(API_CACHE);
    caches.delete(DASHBOARD_CACHE);
  }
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

  if (isDashboardApi(url)) {
    event.respondWith(networkFirst(request, DASHBOARD_CACHE));
    return;
  }

  if (isApiRequest(url)) {
    event.respondWith(networkFirst(request, API_CACHE));
    return;
  }
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (mayCache(cached)) return cached;
  try {
    const response = await fetch(request);
    if (response.ok && mayCache(response)) cache.put(request, response.clone());
    return response;
  } catch {
    return new Response('', { status: 503 });
  }
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok && mayCache(response)) cache.put(request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(request);
    if (mayCache(cached)) return cached;
    return new Response(JSON.stringify({ error: 'offline', cached: false }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'X-Offline': 'true' },
    });
  }
}
