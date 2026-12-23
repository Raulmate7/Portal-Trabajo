import crypto from 'crypto';
import type { NextRequest } from 'next/server';

export const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const DEFAULT_MAX_SKEW_SEC = 30;

/**
 * Comprueba que la petición provenga estrictamente de loopback sin cabeceras proxy externas.
 * Reutilizado por endpoints internos (/api/internal/revalidate, /api/admin/session-check, /api/auth/session-check).
 */
export function isStrictLoopbackRequest(request: NextRequest | Request): boolean {
  const cfConnectingIp = (request.headers.get('cf-connecting-ip') || '').trim();
  if (cfConnectingIp) return false;

  const verifiedIp = (request.headers.get('x-verified-client-ip') || '').trim();
  if (verifiedIp && !LOOPBACK_IPS.has(verifiedIp)) return false;

  const realIp = (request.headers.get('x-real-ip') || '').trim();
  if (realIp && !LOOPBACK_IPS.has(realIp)) return false;

  const forwardedFor = (request.headers.get('x-forwarded-for') || '').trim();
  if (forwardedFor) {
    const ips = forwardedFor
      .split(',')
      .map((ip) => ip.trim())
      .filter(Boolean);
    if (ips.some((ip) => !LOOPBACK_IPS.has(ip))) return false;
  }

  const host = (request.headers.get('host') || '').toLowerCase();
  return host.startsWith('127.0.0.1') || host.startsWith('localhost') || host.startsWith('[::1]');
}

/**
 * Genera token interno HMAC-SHA256 con marca temporal para llamadas loopback Edge -> Node.
 * Formato: `<tsSec>.<hmacHex>` firmando `internal_session_check:<tsSec>:<route>`.
 */
export function computeInternalSessionCheckTokenNode(
  route: string,
  tsSec = Math.floor(Date.now() / 1000)
): string {
  const secret = process.env.ADMIN_SESSION_SECRET || '';
  if (!secret || secret.trim().length < 32 || !route) return '';
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`internal_session_check:${tsSec}:${route}`)
    .digest('hex');
  return `${tsSec}.${sig}`;
}

/**
 * Valida token interno HMAC-SHA256 con ventana temporal estricta (|now - tsSec| <= maxSkewSec).
 */
export function verifyInternalSessionCheckTokenNode(
  provided: string,
  route: string,
  maxSkewSec = DEFAULT_MAX_SKEW_SEC,
  nowSec = Math.floor(Date.now() / 1000)
): boolean {
  const secret = process.env.ADMIN_SESSION_SECRET || '';
  if (!secret || secret.trim().length < 32 || !provided || !route) return false;
  const trimmed = provided.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0) return false;
  const tsRaw = trimmed.slice(0, dotIdx);
  const sigHex = trimmed.slice(dotIdx + 1);
  if (!/^\d{10,12}$/.test(tsRaw) || !/^[0-9a-f]{64}$/i.test(sigHex)) return false;
  const tsSec = Number(tsRaw);
  if (!Number.isSafeInteger(tsSec) || Math.abs(nowSec - tsSec) > maxSkewSec) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`internal_session_check:${tsSec}:${route}`)
    .digest('hex');
  const a = Buffer.from(sigHex.toLowerCase());
  const b = Buffer.from(expected.toLowerCase());
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
