const PRECACHE = 'portal-precache-v5';
const STATIC_CACHE = 'portal-static-v5';
const ASSET_CACHE = 'portal-assets-v5';
const MAX_STATIC_ENTRIES = 80;
const MAX_ASSET_ENTRIES = 60;
const NAV_TIMEOUT_MS = 6500;
const OFFLINE_URLS = ['/offline', '/manifest.json', '/icon-192.png'];
const EXCLUDED_ASSET_PATHS = new Set(['/sw.js', '/OneSignalSDKWorker.js']);

const OFFLINE_FALLBACK_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Sin conexión - Portal Trabajo IT</title>
  <style>
    :root{color-scheme:light dark;--bg:#eef0f3;--surface:#ffffff;--ink:#0b0c0e;--muted:#4b5563;--border:#d4d8e0;--accent:#1f2de6;--accent-ink:#ffffff}
    @media (prefers-color-scheme: dark){
      :root{--bg:#0a0d14;--surface:#131824;--ink:#e9edf3;--muted:#8b95a7;--border:rgba(233,237,243,0.16);--accent:#5ab9fc;--accent-ink:#0a0d14}
    }
    body{font-family:system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--ink);margin:0;padding:32px 16px;display:flex;align-items:center;justify-content:center;min-height:100vh}
    main{max-width:460px;background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:24px}
    h1{font-size:20px;font-weight:500;margin:0 0 8px}
    p{font-size:15px;color:var(--muted);line-height:1.5;margin:0 0 16px}
    button{min-height:44px;padding:10px 16px;border-radius:6px;border:0;background:var(--accent);color:var(--accent-ink);font-weight:500;cursor:pointer}
    button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  </style>
</head>
<body>
  <main>
    <h1>Sin conexión a internet</h1>
    <p>No hemos podido conectar con Portal Trabajo IT. Revisa tu conexión y vuelve a intentarlo.</p>
    <button onclick="location.reload()">Reintentar conexión</button>
  </main>
</body>
</html>`;

async function enforceCacheLimit(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxEntries) {
      const excess = keys.length - maxEntries;
      for (let i = 0; i < excess; i++) {
        await cache.delete(keys[i]);
      }
    }
  } catch {}
}

async function touchLruEntry(cache, request, response) {
  try {
    await cache.delete(request);
    await cache.put(request, response.clone());
  } catch {}
}

async function getOfflineResponse() {
  const precache = await caches.open(PRECACHE);
  const cachedOffline = (await precache.match('/offline')) || (await caches.match('/offline'));
  return (
    cachedOffline ||
    new Response(OFFLINE_FALLBACK_HTML, {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    })
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PRECACHE).then((cache) => {
      return cache.addAll(OFFLINE_URLS).catch(() => {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  const keep = new Set([PRECACHE, STATIC_CACHE, ASSET_CACHE]);
  event.waitUntil(
    caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames.filter((name) => !keep.has(name)).map((name) => caches.delete(name))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (EXCLUDED_ASSET_PATHS.has(url.pathname)) return;

  // SEC-061 + R3-M04-003: Network-First estricto con timeout lie-fi y fallback 502/503/504
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), NAV_TIMEOUT_MS);
        try {
          const networkRes = await fetch(request, { signal: controller.signal });
          if (networkRes.status === 502 || networkRes.status === 503 || networkRes.status === 504) {
            return await getOfflineResponse();
          }
          return networkRes;
        } catch {
          return await getOfflineResponse();
        } finally {
          clearTimeout(timer);
        }
      })()
    );
    return;
  }

  // Next.js chunks con hash: Cache-First con captura de error y evicción LRU acotada
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const fetchRes = await fetch(request);
          if (fetchRes.ok) {
            await cache.put(request, fetchRes.clone());
            event.waitUntil(enforceCacheLimit(STATIC_CACHE, MAX_STATIC_ENTRIES));
          }
          return fetchRes;
        } catch {
          return new Response('', { status: 504, statusText: 'Chunk unavailable offline' });
        }
      })
    );
    return;
  }

  // Assets públicos no-hashed: Stale-While-Revalidate con límite LRU (aislado del precaché)
  if (
    request.destination === 'image' ||
    request.destination === 'font' ||
    request.destination === 'style' ||
    request.destination === 'script'
  ) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then(async (fetchRes) => {
            if (fetchRes.ok) {
              await touchLruEntry(cache, request, fetchRes);
              event.waitUntil(enforceCacheLimit(ASSET_CACHE, MAX_ASSET_ENTRIES));
            }
            return fetchRes;
          })
          .catch(() => cached || new Response('', { status: 504 }));
        return cached || networkPromise;
      })
    );
  }
});
