import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { companyLogoLimiter, getClientIp } from '@/lib/rate-limit';
import { isSafePublicUrl, resolveAndValidatePublicUrl } from '@/lib/urlSafety';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';

const DOMAIN_REGEX = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*\.[a-z]{2,24}$/;

const ALLOWED_RASTER_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

const LOGO_SANDBOX_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

const MONOGRAM_PALETTE = [
  '#1d4ed8', '#0f766e', '#7c3aed', '#be123c',
  '#b45309', '#0369a1', '#4338ca', '#15803d',
];

function buildDeterministicMonogramSvg(domain: string): NextResponse {
  const labelPart = (domain.split('.')[0] || 'co').replace(/[^a-z0-9]/gi, '').toUpperCase();
  const initials = (labelPart.slice(0, 2) || 'IT').padEnd(1, 'I');
  let hash = 0;
  for (let i = 0; i < domain.length; i++) {
    hash = (hash * 31 + domain.charCodeAt(i)) >>> 0;
  }
  const bg = MONOGRAM_PALETTE[hash % MONOGRAM_PALETTE.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" role="img" aria-label="${initials}"><rect width="64" height="64" rx="12" fill="${bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="24" font-weight="700">${initials}</text></svg>`;
  return new NextResponse(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': LOGO_SANDBOX_CSP,
    },
  });
}

export async function GET(request: NextRequest) {
  const rl = await companyLogoLimiter.limitAsync(getClientIp(request));
  if (!rl.success) {
    return new NextResponse(null, { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const rawDomain = (searchParams.get('domain') || '').trim().toLowerCase();

  if (!rawDomain || rawDomain.length > 120 || !DOMAIN_REGEX.test(rawDomain)) {
    return new NextResponse(null, { status: 400 });
  }

  if (
    rawDomain === 'localhost' ||
    rawDomain.endsWith('.local') ||
    rawDomain.endsWith('.internal') ||
    rawDomain.endsWith('.localhost')
  ) {
    return new NextResponse(null, { status: 403 });
  }

  // CAT-016 & M05-037: Cache Redis (logo o NONE) + match exacto indexado por dominio
  const cacheKey = `logo:url:v1:${rawDomain}`;
  try {
    const cachedEntry = await cacheGetJson<{ url: string | null }>(cacheKey).catch(() => null);
    let logoUrl = '';
    if (cachedEntry !== null) {
      if (!cachedEntry.url) {
        return buildDeterministicMonogramSvg(rawDomain);
      }
      logoUrl = cachedEntry.url;
    } else {
      const res = await pool.query(
        `SELECT logo_url
         FROM companies
         WHERE logo_url IS NOT NULL AND logo_url != ''
           AND domain = $1
         LIMIT 1`,
        [rawDomain]
      );
      logoUrl = res.rows?.[0]?.logo_url ? String(res.rows[0].logo_url).trim() : '';
      // TTL corto (300s) para misses negativos evitando saturación de Redis por dominios aleatorios
      await cacheSetJson(cacheKey, { url: logoUrl || null }, logoUrl ? 86400 : 300).catch(() => {});
    }

    if (logoUrl && isSafePublicUrl(logoUrl) && (await resolveAndValidatePublicUrl(logoUrl))) {
      const upstream = await fetch(logoUrl, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(1800),
      });
      if (upstream.ok) {
        const mimeType = (upstream.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
        if (ALLOWED_RASTER_MIME_TYPES.has(mimeType)) {
          const buf = await upstream.arrayBuffer();
          if (buf.byteLength > 0 && buf.byteLength <= 512 * 1024) {
            return new NextResponse(buf, {
              status: 200,
              headers: {
                'Content-Type': mimeType,
                'Cache-Control': 'public, max-age=604800, s-maxage=604800, stale-while-revalidate=86400',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': LOGO_SANDBOX_CSP,
              },
            });
          }
        }
      }
    }
  } catch {}

  return buildDeterministicMonogramSvg(rawDomain);
}
