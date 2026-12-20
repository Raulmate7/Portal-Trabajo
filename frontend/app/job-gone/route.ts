import { NextResponse } from 'next/server';
import { BASE_URL } from '@/lib/constants';

export const dynamic = 'force-static';

export async function GET() {
  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, follow" />
  <title>Oferta cerrada (410) | Portal Trabajo IT</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 24px; }
    main { max-width: 560px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }
    .code { font-family: ui-monospace, monospace; font-size: 13px; color: #64748b; text-transform: uppercase; letter-spacing: 0.06em; }
    h1 { font-size: 24px; margin: 8px 0 12px; line-height: 1.25; }
    p { font-size: 15px; color: #475569; line-height: 1.6; margin: 0 0 24px; }
    .links { display: flex; flex-wrap: wrap; gap: 10px; }
    a { display: inline-block; padding: 10px 16px; border-radius: 8px; text-decoration: none; font-size: 14px; font-weight: 500; }
    .primary { background: #1f2de6; color: #ffffff; }
    .secondary { background: #f1f5f9; color: #0f172a; border: 1px solid #cbd5e1; }
  </style>
</head>
<body>
  <main>
    <div class="code">HTTP 410 Gone</div>
    <h1>Esta oferta de empleo ya se ha cerrado</h1>
    <p>La vacante que buscas ha expirado o fue retirada definitivamente. Explora ofertas IT activas y actualizadas hoy en España y en remoto.</p>
    <div class="links">
      <a class="primary" href="${BASE_URL}/trabajos/informatica-tecnologia">Ver ofertas activas</a>
      <a class="secondary" href="${BASE_URL}/trabajo-remoto">Empleo 100% remoto</a>
      <a class="secondary" href="${BASE_URL}/salarios">Salarios IT</a>
    </div>
  </main>
</body>
</html>`;

  return new NextResponse(html, {
    status: 410,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Robots-Tag': 'noindex, follow',
      'Cache-Control': 'public, max-age=86400, s-maxage=86400',
    },
  });
}
