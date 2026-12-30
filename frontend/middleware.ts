import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';
import { CONSENT_MODE_INIT_SCRIPT, THEME_INITIALIZER_SCRIPT } from '@/lib/headScripts';

let cachedHeadHashesPromise: Promise<string> | null = null;
async function getHeadScriptHashesEdge(): Promise<string> {
  if (!cachedHeadHashesPromise) {
    cachedHeadHashesPromise = (async () => {
      const encoder = new TextEncoder();
      const digestHash = async (src: string) => {
        const buf = await crypto.subtle.digest('SHA-256', encoder.encode(src));
        let bin = '';
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return `'sha256-${btoa(bin)}'`;
      };
      const [hConsent, hTheme] = await Promise.all([
        digestHash(CONSENT_MODE_INIT_SCRIPT),
        digestHash(THEME_INITIALIZER_SCRIPT),
      ]);
      return `${hConsent} ${hTheme}`;
    })();
  }
  return cachedHeadHashesPromise;
}

// SEC-037 & M04-003: CSP estricta con nonce en rutas dinámicas sensibles (/admin, /login, /registro)
// y política cacheable por host allowlist en rutas públicas estáticas/ISR (sin 'unsafe-eval').
function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

const PUBLIC_CONNECT_ALLOWLIST = [
  "'self'",
  'https://www.google-analytics.com',
  'https://region1.google-analytics.com',
  'https://analytics.google.com',
  'https://www.googletagmanager.com',
  'https://pagead2.googlesyndication.com',
  'https://googleads.g.doubleclick.net',
  'https://onesignal.com',
  'https://api.onesignal.com',
  'https://cdn.onesignal.com',
  'https://api.stripe.com',
  'https://checkout.stripe.com',
  'https://challenges.cloudflare.com',
].join(' ');

function buildPublicStaticCsp(): string {
  return `default-src 'self'; script-src 'self' 'unsafe-inline' https://pagead2.googlesyndication.com https://cdn.onesignal.com https://onesignal.com https://www.googletagmanager.com https://js.stripe.com https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https:; font-src 'self' https://fonts.gstatic.com; connect-src ${PUBLIC_CONNECT_ALLOWLIST}; frame-src 'self' https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://www.youtube.com https://js.stripe.com https://checkout.stripe.com https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; form-action 'self' https://checkout.stripe.com; frame-ancestors 'none'; upgrade-insecure-requests;`;
}

function buildStrictDynamicDefaultCsp(nonce: string, headHashes: string): string {
  return `default-src 'self'; script-src 'self' 'nonce-${nonce}' ${headHashes} 'strict-dynamic' https://pagead2.googlesyndication.com https://cdn.onesignal.com https://onesignal.com https://www.googletagmanager.com https://js.stripe.com https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https:; font-src 'self' https://fonts.gstatic.com; connect-src ${PUBLIC_CONNECT_ALLOWLIST}; frame-src 'self' https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://www.youtube.com https://js.stripe.com https://checkout.stripe.com https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; form-action 'self' https://checkout.stripe.com; frame-ancestors 'none'; upgrade-insecure-requests;`;
}

function buildAdminCsp(nonce: string, headHashes: string): string {
  return `default-src 'self'; script-src 'self' 'nonce-${nonce}' ${headHashes} 'strict-dynamic' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; connect-src 'self' https://challenges.cloudflare.com; frame-src 'self' https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests;`;
}

function applySecurityHeaders(response: NextResponse, csp: string): NextResponse {
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Content-Security-Policy', csp);
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), usb=()');
  response.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  response.headers.set('Cross-Origin-Resource-Policy', 'same-site');
  if (process.env.NODE_ENV === 'production') {
    response.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }
  return response;
}

function getAllowedHosts(): Set<string> {
  const allowedHosts = new Set(['portalempleoit.com', 'www.portalempleoit.com']);
  if (process.env.NODE_ENV !== 'production') {
    allowedHosts.add('localhost');
    allowedHosts.add('127.0.0.1');
  }
  for (const envUrl of [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_BASE_URL,
  ]) {
    if (envUrl) {
      try {
        allowedHosts.add(new URL(envUrl).hostname);
      } catch { }
    }
  }
  return allowedHosts;
}

const CANONICAL_PROD_BASE = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  process.env.NEXT_PUBLIC_BASE_URL ||
  'https://portalempleoit.com'
).replace(/\/+$/, '');

function getPublicBaseUrl(request: NextRequest): string {
  if (process.env.NODE_ENV === 'production') {
    return CANONICAL_PROD_BASE;
  }
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (
    forwardedHost &&
    !/^localhost(?::\d+)?$/i.test(forwardedHost) &&
    !/^127\.0\.0\.1(?::\d+)?$/.test(forwardedHost)
  ) {
    const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
    return `${proto}://${forwardedHost}`;
  }
  return request.nextUrl.origin;
}

const CUANTO_GANA_ROLE_ALIASES: Record<string, string> = {
  'desarrollador-frontend': 'frontend',
  'programador-frontend': 'frontend',
  'frontend-developer': 'frontend',
  'desarrollador-backend': 'backend',
  'programador-backend': 'backend',
  'backend-developer': 'backend',
  'desarrollador-fullstack': 'fullstack',
  'desarrollador-full-stack': 'fullstack',
  'programador-fullstack': 'fullstack',
  'full-stack': 'fullstack',
  'programador-python': 'python',
  'desarrollador-python': 'python',
  'ingeniero-python': 'python',
  'desarrollador-react': 'react',
  'programador-react': 'react',
  'desarrollador-node': 'node',
  'programador-node': 'node',
  'nodejs': 'node',
  'programador-java': 'java',
  'desarrollador-java': 'java',
  'desarrollador-typescript': 'typescript',
  'programador-typescript': 'typescript',
  'programador-javascript': 'javascript',
  'desarrollador-javascript': 'javascript',
  'ingeniero-aws': 'aws',
  'arquitecto-aws': 'aws',
  'ingeniero-devops': 'devops',
  'sre': 'devops',
  'ingeniero-kubernetes': 'kubernetes',
  'k8s': 'kubernetes',
  'ingeniero-docker': 'docker',
  'ingeniero-terraform': 'terraform',
  'programador-go': 'go',
  'golang': 'go',
  'programador-rust': 'rust',
  'programador-php': 'php',
  'desarrollador-php': 'php',
  'desarrollador-net': 'csharp',
  'desarrollador-dotnet': 'csharp',
  'desarrollador-csharp': 'csharp',
  'dotnet': 'csharp',
  'c-sharp': 'csharp',
  'desarrollador-flutter': 'flutter',
  'programador-flutter': 'flutter',
  'especialista-sql': 'sql',
  'ingeniero-sql': 'sql',
  'dba': 'sql',
  'ciberseguridad': 'cybersecurity',
  'especialista-ciberseguridad': 'cybersecurity',
  'ingeniero-ciberseguridad': 'cybersecurity',
  'data-engineer': 'data',
  'data-scientist': 'data',
  'ingeniero-datos': 'data',
  'ingeniero-de-datos': 'data',
  'cientifico-datos': 'data',
  'machine-learning': 'data',
  'inteligencia-artificial': 'data',
  'ia': 'data',
  'ai': 'data',
  'desarrollador-mobile': 'mobile',
  'desarrollador-android': 'mobile',
  'desarrollador-ios': 'mobile',
  'android': 'mobile',
  'ios': 'mobile',
  'desarrollador-angular': 'angular',
  'programador-angular': 'angular',
  'desarrollador-vue': 'vue',
  'vuejs': 'vue',
  'desarrollador-salesforce': 'salesforce',
  'consultor-salesforce': 'salesforce',
};

// SEC-2026-070: Límite de frecuencia en Edge Middleware para rutas costosas /opengraph-image (Satori/Resvg)
const ogRateBuckets = new Map<string, { count: number; resetAt: number }>();
const OG_RATE_WINDOW_MS = 60_000;
const OG_RATE_MAX_REQ = 45;

function allowOgImageRequest(request: NextRequest): { allowed: boolean; remaining: number; resetInSec: number } {
  const clientIp =
    request.headers.get('x-verified-client-ip')?.trim() ||
    request.headers.get('cf-connecting-ip')?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    'unknown';
  const now = Date.now();
  const prev = ogRateBuckets.get(clientIp);
  if (!prev || prev.resetAt <= now) {
    if (ogRateBuckets.size > 4000) {
      for (const [k, v] of ogRateBuckets.entries()) {
        if (v.resetAt <= now) ogRateBuckets.delete(k);
      }
    }
    ogRateBuckets.set(clientIp, { count: 1, resetAt: now + OG_RATE_WINDOW_MS });
    return { allowed: true, remaining: OG_RATE_MAX_REQ - 1, resetInSec: 60 };
  }
  prev.count += 1;
  const resetInSec = Math.max(1, Math.ceil((prev.resetAt - now) / 1000));
  return {
    allowed: prev.count <= OG_RATE_MAX_REQ,
    remaining: Math.max(0, OG_RATE_MAX_REQ - prev.count),
    resetInSec,
  };
}

async function computeInternalSessionCheckTokenEdge(route: string): Promise<string> {
  const secret = process.env.ADMIN_SESSION_SECRET || '';
  if (!secret || secret.trim().length < 32 || !route) return '';
  try {
    const tsSec = Math.floor(Date.now() / 1000);
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sig = await crypto.subtle.sign(
      'HMAC',
      key,
      encoder.encode(`internal_session_check:${tsSec}:${route}`)
    );
    const hex = Array.from(new Uint8Array(sig))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `${tsSec}.${hex}`;
  } catch {
    return '';
  }
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const buf = new ArrayBuffer(hex.length / 2);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Verificación criptográfica HMAC-SHA256 de admin_session en Edge Runtime (SEC-018).
 */
async function verifyAdminSessionEdge(token: string | undefined): Promise<boolean> {
  if (!token || !token.includes('.')) return false;
  // SEC-2026-016: sin fallback a ADMIN_PASSWORD; se exige ADMIN_SESSION_SECRET propio (>= 32 caracteres)
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || secret.trim().length < 32) return false;

  const parts = token.split('.');
  // SEC-2026-021: Únicamente formato {ts}.{ver}.{jti}.{sig} (4 partes)
  if (parts.length !== 4) return false;

  const timestampStr = parts[0];
  const timestamp = parseInt(timestampStr, 10);
  const SESSION_DURATION = 8 * 60 * 60 * 1000;
  const now = Date.now();
  if (isNaN(timestamp) || now - timestamp > SESSION_DURATION || now < timestamp) {
    return false;
  }

  const signatureHex = parts[3];
  const sigBytes = hexToBytes(signatureHex);
  if (!sigBytes) return false;

  const payload = `admin_session:${parts[0]}:${parts[1]}:${parts[2]}`;

  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    return await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(payload));
  } catch {
    return false;
  }
}

/**
 * Verificación criptográfica HMAC-SHA256 de user_session en Edge Runtime.
 * Formato: {userId}.{issuedAt}.{expiresAt}.{sessionVersion}.{jti}.{hmac}
 */
async function _verifyUserSessionEdgeUnused(token: string | undefined): Promise<boolean> {
  if (!token || !token.includes('.')) return false;
  const isProd = process.env.NODE_ENV === 'production';
  const secret =
    process.env.USER_SESSION_SECRET ||
    (isProd ? undefined : process.env.APP_SECRET);
  const minLen = isProd ? 32 : 16;
  if (!secret || secret.trim().length < minLen) return false;

  const parts = token.split('.');
  if (parts.length !== 6) return false;

  const [userIdStr, issuedAtStr, expiresAtStr, versionStr, jti, sigHex] = parts;
  const userId = parseInt(userIdStr, 10);
  const issuedAt = parseInt(issuedAtStr, 10);
  const expiresAt = parseInt(expiresAtStr, 10);
  const sessionVersion = parseInt(versionStr, 10);

  const now = Date.now();
  if (
    isNaN(userId) ||
    userId <= 0 ||
    isNaN(issuedAt) ||
    isNaN(expiresAt) ||
    isNaN(sessionVersion) ||
    !jti ||
    now > expiresAt ||
    issuedAt > now + 60000
  ) {
    return false;
  }

  const sigBytes = hexToBytes(sigHex);
  if (!sigBytes) return false;

  const payload = `user_session:${userId}:${issuedAt}:${expiresAt}:${sessionVersion}:${jti}`;
  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret.trim()),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    return await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(payload));
  } catch {
    return false;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // 0. Consolidar www.portalempleoit.com -> https://portalempleoit.com (301)
  const reqHost = (request.headers.get('host') || '').split(':')[0].toLowerCase();
  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    reqHost === 'www.portalempleoit.com'
  ) {
    return NextResponse.redirect(new URL(`${pathname}${search}`, 'https://portalempleoit.com'), 301);
  }

  // 1. Bloqueo en profundidad de archivos sensibles, dotfiles y backups (Vector 33)
  if (
    (pathname.startsWith('/.') && !pathname.startsWith('/.well-known')) ||
    /\.(sql|bak|backup|config|conf|ini|log|sh|py|yml|yaml|tar|gz|zip|swp|php)$/i.test(pathname) ||
    pathname.includes('package.json') ||
    pathname.includes('tsconfig.json') ||
    pathname.includes('package-lock.json') ||
    pathname.includes('composer.json') ||
    pathname.includes('composer.lock') ||
    pathname.includes('Dockerfile')
  ) {
    return new NextResponse('Not Found', { status: 404 });
  }

  // 1.5 Rate limit específico en las 13 rutas dinámicas /opengraph-image (SEC-2026-070)
  if (pathname === '/opengraph-image' || pathname.endsWith('/opengraph-image')) {
    const ogRate = allowOgImageRequest(request);
    if (!ogRate.allowed) {
      return new NextResponse('Too Many Requests', {
        status: 429,
        headers: {
          'Retry-After': String(ogRate.resetInSec),
          'X-RateLimit-Limit': String(OG_RATE_MAX_REQ),
          'X-RateLimit-Remaining': '0',
        },
      });
    }
  }

  // 2. Bloqueo en profundidad de archivos sensibles, dotfiles y backups (Vector 33)
  const isMutatingMethod = ['POST', 'PUT', 'DELETE', 'PATCH'].includes(request.method);
  const isServerAction = Boolean(request.headers.get('next-action'));
  const isWebhook = pathname.startsWith('/api/webhooks/');
  const isInternalRevalidate = pathname === '/api/internal/revalidate';

  if ((isServerAction || isMutatingMethod) && !isWebhook) {
    const allowedHosts = getAllowedHosts();
    const origin = request.headers.get('origin');
    const referer = request.headers.get('referer');
    const secFetchSite = request.headers.get('sec-fetch-site');
    const hasAuthBearer = Boolean(
      request.headers.get('authorization') || (isInternalRevalidate && request.headers.get('x-cron-secret'))
    );
    const isRfc8058Unsubscribe =
      pathname === '/api/unsubscribe' &&
      request.method === 'POST' &&
      Boolean(request.nextUrl.searchParams.get('token'));

    if (origin) {
      try {
        const originUrl = new URL(origin);
        if (!allowedHosts.has(originUrl.hostname)) {
          return NextResponse.json(
            { error: 'Violación de directiva de seguridad: origen no autorizado (CSRF)' },
            { status: 403 }
          );
        }
      } catch {
        return NextResponse.json(
          { error: 'Formato de cabecera Origin inválido' },
          { status: 400 }
        );
      }
    } else if (referer) {
      try {
        const refUrl = new URL(referer);
        if (!allowedHosts.has(refUrl.hostname)) {
          return NextResponse.json(
            { error: 'Violación de directiva de seguridad: Referer no autorizado (CSRF)' },
            { status: 403 }
          );
        }
      } catch {
        return NextResponse.json(
          { error: 'Formato de cabecera Referer inválido' },
          { status: 400 }
        );
      }
    } else if (secFetchSite !== 'same-origin' && !hasAuthBearer && !isRfc8058Unsubscribe) {
      return NextResponse.json(
        { error: 'Violación de directiva de seguridad: origen mutante ausente (CSRF)' },
        { status: 403 }
      );
    }
  }

  const nonce = generateNonce();
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('x-pathname', pathname);
  const headHashes = await getHeadScriptHashesEdge();

  // SEO-056: Normalizar a minúsculas con 301 rutas taxonómicas públicas
  if (
    /^\/(trabajos|salarios|empresas|glosario|certificaciones)(\/|$)/i.test(pathname) &&
    pathname !== pathname.toLowerCase()
  ) {
    const base = getPublicBaseUrl(request);
    return NextResponse.redirect(new URL(`${pathname.toLowerCase()}${search}`, base), 301);
  }

  // Fase 1 SEO: Eliminar ?lang=* en /job/* con 301 hacia la URL canónica limpia
  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    pathname.startsWith('/job/') &&
    request.nextUrl.searchParams.has('lang')
  ) {
    const cleanParams = new URLSearchParams(request.nextUrl.searchParams);
    cleanParams.delete('lang');
    const qs = cleanParams.toString();
    const base = getPublicBaseUrl(request);
    return NextResponse.redirect(new URL(`${pathname}${qs ? `?${qs}` : ''}`, base), 301);
  }

  // GSC Root Fix: Redirigir /empresas/[slug]/otros -> /empresas/[slug] con 301 HTTP real en Edge
  const empOtrosMatch = pathname.match(/^\/empresas\/([^/]+)\/otros\/?$/i);
  if (empOtrosMatch && (request.method === 'GET' || request.method === 'HEAD')) {
    const base = getPublicBaseUrl(request);
    return NextResponse.redirect(new URL(`/empresas/${empOtrosMatch[1].toLowerCase()}`, base), 301);
  }

  // SEO-057: Consolidar rutas con versión /en/ real (?lang=en -> /en/...) con 301
  if (request.nextUrl.searchParams.get('lang') === 'en') {
    const cleanParams = new URLSearchParams(request.nextUrl.searchParams);
    cleanParams.delete('lang');
    const qs = cleanParams.toString();
    const base = getPublicBaseUrl(request);

    if (pathname === '/') {
      return NextResponse.redirect(new URL(`/en${qs ? `?${qs}` : ''}`, base), 301);
    }
    if (/^\/trabajo-remoto\/?$/i.test(pathname)) {
      return NextResponse.redirect(new URL(`/en/trabajo-remoto${qs ? `?${qs}` : ''}`, base), 301);
    }
    if (/^\/trabajos\/[^/]+$/i.test(pathname)) {
      return NextResponse.redirect(new URL(`/en${pathname.toLowerCase()}${qs ? `?${qs}` : ''}`, base), 301);
    }
  }

  // SEO-058: Consolidar /cuanto-gana/:rol -> /cuanto-gana-un-:rol-en-espana con 301 (normalizando alias de rol)
  // (Se ejecuta en middleware sobre la URL original para no entrar en bucle con el rewrite de next.config.ts)
  const cuantoGanaMatch = pathname.match(/^\/cuanto-gana\/([a-z0-9-]+)\/?$/i);
  if (cuantoGanaMatch) {
    const rawRol = cuantoGanaMatch[1].toLowerCase();
    const canonicalRol = CUANTO_GANA_ROLE_ALIASES[rawRol] || rawRol;
    const base = getPublicBaseUrl(request);
    return NextResponse.redirect(
      new URL(`/cuanto-gana-un-${canonicalRol}-en-espana${search}`, base),
      301
    );
  }

  const cuantoGanaCanonicalAliasMatch = pathname.match(/^\/cuanto-gana-un-([a-z0-9-]+)-en-espana\/?$/i);
  if (cuantoGanaCanonicalAliasMatch) {
    const rawRol = cuantoGanaCanonicalAliasMatch[1].toLowerCase();
    const canonicalRol = CUANTO_GANA_ROLE_ALIASES[rawRol];
    if (canonicalRol && canonicalRol !== rawRol) {
      const base = getPublicBaseUrl(request);
      return NextResponse.redirect(
        new URL(`/cuanto-gana-un-${canonicalRol}-en-espana${search}`, base),
        301
      );
    }
  }

  // R3-M01-003: Resolver tombstones HTTP 410/301 de ofertas eliminadas preservando código 410 real
  const jobPathMatch = pathname.match(/^\/job\/([^/]+)\/?$/i);
  if (jobPathMatch && (request.method === 'GET' || request.method === 'HEAD')) {
    const seg = decodeURIComponent(jobPathMatch[1]);
    const uuidMatch = seg.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
    const numMatch = seg.match(/(\d{1,20})$/);
    const tombJobId = uuidMatch ? uuidMatch[1] : numMatch ? numMatch[1] : '';
    if (tombJobId) {
      try {
        const port = process.env.PORT || '3000';
        const internalToken = await computeInternalSessionCheckTokenEdge('/api/internal/tombstone-check');
        if (internalToken) {
          const checkRes = await fetch(
            `http://127.0.0.1:${port}/api/internal/tombstone-check?id=${encodeURIComponent(tombJobId)}`,
            {
              headers: { 'x-internal-session-check': internalToken },
              cache: 'no-store',
              signal: AbortSignal.timeout(450),
            }
          );
          if (checkRes.ok) {
            const tomb = (await checkRes.json().catch(() => null)) as {
              action?: string | null;
              redirectPath?: string | null;
            } | null;
            if (tomb?.action === '410') {
              const goneUrl = new URL('/job-gone', request.url);
              if (request.nextUrl.searchParams.get('lang') === 'en') {
                goneUrl.searchParams.set('lang', 'en');
              }
              const goneRes = NextResponse.rewrite(goneUrl, { status: 410 });
              goneRes.headers.set('X-Robots-Tag', 'noindex, follow');
              goneRes.headers.set('Cache-Control', 'public, max-age=86400, s-maxage=86400');
              return goneRes;
            }
            if (
              tomb?.action === '301' &&
              typeof tomb.redirectPath === 'string' &&
              /^\/(?!\/)[a-zA-Z0-9/_-]{1,200}$/.test(tomb.redirectPath)
            ) {
              const base = getPublicBaseUrl(request);
              return NextResponse.redirect(new URL(tomb.redirectPath, base), 301);
            }
          }
        }
      } catch {
        // Fail-open: nunca bloquear fichas activas si el check interno expira
      }
    }
  }

  // 3. Control centralizado y criptográfico de acceso para rutas administrativas (SEC-018 / ADM-013)
  if (pathname.startsWith('/admin')) {
    const adminCsp = buildAdminCsp(nonce, headHashes);
    requestHeaders.set('Content-Security-Policy', adminCsp);
    const applyAdminHeaders = (res: NextResponse): NextResponse => {
      applySecurityHeaders(res, adminCsp);
      res.headers.set('X-Robots-Tag', 'noindex, nofollow');
      res.headers.set('Cache-Control', 'private, no-store, max-age=0');
      res.headers.set('Pragma', 'no-cache');
      return res;
    };

    const sessionCookie = readCookieWithLegacyFallback((n) => request.cookies.get(n)?.value, 'admin_session');

    if (pathname !== '/admin') {
      const publicBase = getPublicBaseUrl(request);
      const sigOk = await verifyAdminSessionEdge(sessionCookie);
      if (!sigOk) {
        return applyAdminHeaders(NextResponse.redirect(new URL('/admin', publicBase)));
      }

      // Verificar revocación inmediata (jti / global_revoke_before / session_version) vía endpoint Node interno
      try {
        const port = process.env.PORT || '3000';
        const cookieHeader = request.headers.get('cookie') || '';
        const internalToken = await computeInternalSessionCheckTokenEdge('/api/admin/session-check');
        const headers: Record<string, string> = {};
        if (cookieHeader) headers.cookie = cookieHeader;
        if (internalToken) headers['x-internal-session-check'] = internalToken;
        const checkRes = await fetch(`http://127.0.0.1:${port}/api/admin/session-check`, {
          method: 'GET',
          headers,
          cache: 'no-store',
          signal: AbortSignal.timeout(1200),
        });
        if (checkRes.status === 401 || checkRes.status === 403) {
          return applyAdminHeaders(NextResponse.redirect(new URL('/admin', publicBase)));
        }
      } catch {
        // M09-020: En producción fallar cerrado ante timeout/error de verificación de revocación
        if (process.env.NODE_ENV === 'production') {
          return applyAdminHeaders(
            NextResponse.redirect(new URL('/admin?reason=session_check_timeout', publicBase))
          );
        }
      }
    }

    const response = NextResponse.next({
      request: { headers: requestHeaders },
    });

    // Cabeceras estrictas específicas para la sección de administración (anti-clickjacking, HSTS y no-cache)
    return applyAdminHeaders(response);
  }

  // 3.5 La redirección de usuarios ya autenticados fuera de /login y /registro se ejecuta en SSR Node.js
  // (M09-017: elimina salto HTTP loopback /api/auth/session-check desde Edge Middleware).

  // 4. Cabeceras de seguridad globales para el resto del portal (Vector 31 + M04-003)
  const needsStrictNonce =
    pathname === '/login' ||
    pathname.startsWith('/login/') ||
    pathname === '/registro' ||
    pathname.startsWith('/registro/');
  const routeCsp = needsStrictNonce
    ? buildStrictDynamicDefaultCsp(nonce, headHashes)
    : buildPublicStaticCsp();
  if (needsStrictNonce) {
    requestHeaders.set('Content-Security-Policy', routeCsp);
  }
  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  if (pathname === '/api/widget') {
    response.headers.set('X-Content-Type-Options', 'nosniff');
    response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
    response.headers.delete('X-Frame-Options');
  } else {
    applySecurityHeaders(response, routeCsp);
  }

  if (
    pathname === '/login' ||
    pathname === '/registro' ||
    pathname === '/recuperar-password' ||
    pathname === '/gracias' ||
    pathname === '/darse-de-baja' ||
    pathname === '/perfil' ||
    pathname.startsWith('/mi-perfil') ||
    pathname.startsWith('/ofertas-guardadas') ||
    pathname.startsWith('/empresa-dashboard') ||
    pathname.startsWith('/afiliados-empresa') ||
    pathname === '/offline'
  ) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  // Fase 1 SEO: Blindar desindexación HTTP de /contacto?... y parámetros de filtro/tracking
  const hasAnySearchParam = request.nextUrl.searchParams.size > 0;
  if (pathname === '/contacto' && hasAnySearchParam) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
    response.headers.set('Link', `<${CANONICAL_PROD_BASE}/contacto>; rel="canonical"`);
  } else if (
    hasAnySearchParam &&
    !pathname.startsWith('/api/') &&
    !response.headers.has('X-Robots-Tag')
  ) {
    const hasStrictNofollowParam =
      request.nextUrl.searchParams.has('motivo') ||
      request.nextUrl.searchParams.has('job_id');
    const FILTER_OR_TRACKING_PARAMS = [
      'q',
      'location',
      'ubicacion',
      'modality',
      'min_salary',
      'max_salary',
      'experience',
      'date_range',
      'sort',
      'order',
      'with_salary',
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'fbclid',
      'gclid',
    ];
    if (hasStrictNofollowParam) {
      response.headers.set('X-Robots-Tag', 'noindex, nofollow');
    } else if (FILTER_OR_TRACKING_PARAMS.some((p) => request.nextUrl.searchParams.has(p))) {
      response.headers.set('X-Robots-Tag', 'noindex, follow');
    }
  }

  if (
    pathname === '/recuperar-password' ||
    pathname === '/darse-de-baja' ||
    pathname.startsWith('/mi-perfil') ||
    pathname.startsWith('/empresa-dashboard') ||
    pathname.startsWith('/afiliados-empresa')
  ) {
    response.headers.set('Referrer-Policy', 'no-referrer');
  }

  // SEC-2026-072: No almacenar respuestas autenticadas/administrativas/RGPD en cachés compartidas
  if (pathname.startsWith('/api/admin/') || pathname.startsWith('/api/auth/')) {
    response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    response.headers.set('Pragma', 'no-cache');
  }

  // GSC Phase 4: Evitar que Googlebot indexe rutas OG dinámicas como HTML y favorecer caché larga en CDN
  if (
    pathname === '/opengraph-image' ||
    pathname.endsWith('/opengraph-image') ||
    pathname.startsWith('/api/og/')
  ) {
    response.headers.set('X-Robots-Tag', 'noindex, noarchive');
    response.headers.set(
      'Cache-Control',
      'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400'
    );
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * SEC-2026-045: Excluir únicamente prefijos técnicos y archivos estáticos reales conocidos,
     * evitando bypass de middleware en rutas dinámicas con sufijos .png/.svg/.jpg.
     */
    '/((?!_next/static|_next/image|favicon\\.ico|ads\\.txt|apple-touch-icon\\.png|google9700929cee55f363\\.html|icon-192\\.png|icon-512\\.png|icon-maskable-512\\.png|logo\\.png|manifest\\.json|og-image\\.png|OneSignalSDKWorker\\.js|sw\\.js|robots\\.txt|sitemap\\.xml).*)',
  ],
};

