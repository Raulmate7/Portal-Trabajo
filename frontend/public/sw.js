const CACHE_NAME = 'portal-trabajo-cache-v3';
const OFFLINE_URLS = ['/offline'];
const OFFLINE_FALLBACK_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Sin conexion - Portal Trabajo IT</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#fafafa;color:#111827;margin:0;padding:32px 16px;display:flex;align-items:center;justify-content:center;min-height:100vh}
    main{max-width:460px;background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:24px}
    h1{font-size:20px;margin:0 0 8px}
    p{font-size:15px;color:#4b5563;line-height:1.5;margin:0 0 16px}
    button{min-height:44px;padding:10px 16px;border-radius:6px;border:0;background:#1d4ed8;color:#fff;font-weight:600;cursor:pointer}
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

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(OFFLINE_URLS).catch(() => {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const isSameOrigin = request.url.startsWith(self.location.origin);

  // SEC-061: Estrategia Network-First estricta para documentos HTML sin cachear '/'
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
  } else if (
    isSameOrigin &&
    (request.destination === 'image' ||
      request.destination === 'font' ||
      request.destination === 'style' ||
      request.destination === 'script' ||
      new URL(request.url).pathname.startsWith('/_next/static/'))
  ) {
    event.respondWith(
      caches.match(request).then((response) => {
        return (
          response ||
          fetch(request).then((fetchRes) => {
            if (fetchRes.ok) {
              const copy = fetchRes.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return fetchRes;
          })
        );
      })
    );
  }
});
