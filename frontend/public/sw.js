const STATIC_CACHE = 'portal-static-v4';
const ASSET_CACHE = 'portal-assets-v4';
const MAX_STATIC_ENTRIES = 80;
const MAX_ASSET_ENTRIES = 60;
const OFFLINE_URLS = ['/offline', '/manifest.json', '/icon-192.png'];

const OFFLINE_FALLBACK_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Sin conexion - Portal Trabajo IT</title>
  <style>
    :root{color-scheme:light dark;--bg:#eef0f3;--surface:#ffffff;--ink:#0b0c0e;--muted:#4b5563;--border:#d4d8e0;--accent:#1f2de6}
    @media (prefers-color-scheme: dark){
      :root{--bg:#0a0d14;--surface:#131824;--ink:#e9edf3;--muted:#8b95a7;--border:rgba(233,237,243,0.16);--accent:#5ab9fc}
    }
    body{font-family:system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--ink);margin:0;padding:32px 16px;display:flex;align-items:center;justify-content:center;min-height:100vh}
    main{max-width:460px;background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:24px}
    h1{font-size:20px;margin:0 0 8px}
    p{font-size:15px;color:var(--muted);line-height:1.5;margin:0 0 16px}
    button{min-height:44px;padding:10px 16px;border-radius:6px;border:0;background:var(--accent);color:#fff;font-weight:600;cursor:pointer}
  </style>
</head>
<body>
  <main>
    <h1>Sin conexion a internet</h1>
    <p>No hemos podido conectar con Portal Trabajo IT. Revisa tu conexion y vuelve a intentarlo.</p>
    <button onclick="location.reload()">Reintentar conexion</button>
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

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(ASSET_CACHE).then((cache) => {
      return cache.addAll(OFFLINE_URLS).catch(() => {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  const keep = new Set([STATIC_CACHE, ASSET_CACHE]);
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

  // SEC-061: Network-First estricto para documentos HTML sin cachear '/'
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOffline = await caches.match('/offline');
        return (
          cachedOffline ||
          new Response(OFFLINE_FALLBACK_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          })
        );
      })
    );
    return;
  }

  // Next.js chunks con hash: Cache-First con evicción LRU acotada
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const fetchRes = await fetch(request);
        if (fetchRes.ok) {
          await cache.put(request, fetchRes.clone());
          enforceCacheLimit(STATIC_CACHE, MAX_STATIC_ENTRIES);
        }
        return fetchRes;
      })
    );
    return;
  }

  // Assets públicos no-hashed: Stale-While-Revalidate con límite LRU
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
              await cache.put(request, fetchRes.clone());
              enforceCacheLimit(ASSET_CACHE, MAX_ASSET_ENTRIES);
            }
            return fetchRes;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
  }
});
