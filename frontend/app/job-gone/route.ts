import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const isEn = request.nextUrl.searchParams.get('lang') === 'en';
  const html = `<!doctype html>
<html lang="${isEn ? 'en' : 'es'}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, follow" />
  <title>${isEn ? 'Job closed (410) | Portal Empleo IT' : 'Oferta cerrada (410) | Portal Empleo IT'}</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 24px; }
    main { max-width: 580px; width: 100%; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }
    .brand { font-size: 13px; font-weight: 700; color: #1f2de6; margin-bottom: 16px; letter-spacing: 0.02em; }
    .code { font-family: ui-monospace, monospace; font-size: 12px; color: #64748b; text-transform: uppercase; letter-spacing: 0.06em; }
    h1 { font-size: 24px; margin: 8px 0 12px; line-height: 1.25; }
    p { font-size: 15px; color: #475569; line-height: 1.6; margin: 0 0 20px; }
    form { display: flex; gap: 8px; margin-bottom: 20px; }
    input[type="search"] { flex: 1; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; color: #0f172a; }
    button { padding: 10px 16px; border: 0; border-radius: 8px; background: #1f2de6; color: #ffffff; font-size: 14px; font-weight: 600; cursor: pointer; }
    .links { display: flex; flex-wrap: wrap; gap: 10px; }
    a { display: inline-block; padding: 9px 14px; border-radius: 8px; text-decoration: none; font-size: 13px; font-weight: 500; }
    .primary { background: #1f2de6; color: #ffffff; }
    .secondary { background: #f1f5f9; color: #0f172a; border: 1px solid #cbd5e1; }
  </style>
</head>
<body>
  <main>
    <div class="brand">Portal Empleo IT</div>
    <div class="code">HTTP 410 Gone</div>
    <h1>${isEn ? 'This job opening is permanently closed' : 'Esta oferta de empleo ya se ha cerrado'}</h1>
    <p>${
      isEn
        ? 'This vacancy has expired or been removed. Search active IT jobs in Spain and remote positions below.'
        : 'La vacante que buscas ha expirado o fue retirada definitivamente. Busca ofertas IT activas y actualizadas hoy en España y en remoto.'
    }</p>
    <form action="/" method="GET">
      <input type="search" name="q" placeholder="${isEn ? 'Search Python, React, DevOps...' : 'Buscar Python, React, DevOps...'}" aria-label="${isEn ? 'Search active jobs' : 'Buscar ofertas activas'}" />
      <button type="submit">${isEn ? 'Search' : 'Buscar'}</button>
    </form>
    <div class="links">
      <a class="primary" href="/ofertas-hoy">${isEn ? 'Jobs today' : 'Ofertas de hoy'}</a>
      <a class="secondary" href="/mejores-ofertas-semana">${isEn ? 'Best this week' : 'Mejores de la semana'}</a>
      <a class="secondary" href="/trabajo-remoto">${isEn ? '100% remote jobs' : 'Empleo 100% remoto'}</a>
      <a class="secondary" href="/salarios">${isEn ? 'IT salaries' : 'Salarios IT'}</a>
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
