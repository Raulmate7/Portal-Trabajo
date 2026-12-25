import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { getClientIp, subscribeLimiter } from '@/lib/rate-limit';
import { consumeSecureToken, revokeSecureToken } from '@/lib/magicTokens';
import {
  MAGIC_SESSION_COOKIE,
  MAGIC_SESSION_TTL_MS,
  signMagicCookie,
  verifyMagicCookie,
} from '@/lib/magicSessionCookie';

export const dynamic = 'force-dynamic';

async function fetchSubscriberRow(email: string) {
  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT email, tech_keywords, location_pref, frequency, tech_keywords_json,
              referrals_count, min_salary_pref, is_premium, is_active, status
       FROM subscribers
       WHERE email = $1 AND is_active = TRUE AND (status IS NULL OR status != 'erased')
       LIMIT 1`,
      [email]
    );
    return res.rows?.[0] || null;
  } finally {
    client.release();
  }
}

export async function GET(request: NextRequest) {
  const email = verifyMagicCookie(request.cookies.get(MAGIC_SESSION_COOKIE)?.value);
  if (!email) {
    return NextResponse.json({ authenticated: false }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  try {
    const subscriber = await fetchSubscriberRow(email);
    if (!subscriber) {
      return NextResponse.json({ authenticated: false }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    return NextResponse.json(
      { authenticated: true, subscriber },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch {
    return NextResponse.json({ authenticated: false }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
}

export async function POST(request: NextRequest) {
  const clientIp = getClientIp(request);
  const rl = await subscribeLimiter.limitKeyAsync(`magic_session:${clientIp}`);
  if (!rl.success) {
    return NextResponse.json({ success: false, error: 'Demasiadas peticiones.' }, { status: 429 });
  }

  const body = await request.json().catch(() => ({}));
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const token = typeof body?.token === 'string' ? body.token.trim() : '';

  if (!email || !token) {
    return NextResponse.json({ success: false, error: 'Faltan credenciales de enlace mágico.' }, { status: 400 });
  }

  // Resistencia a StrictMode double-mount o recargas rápidas si la cookie ya fue establecida
  const existingCookieEmail = verifyMagicCookie(request.cookies.get(MAGIC_SESSION_COOKIE)?.value);
  if (existingCookieEmail === email) {
    const sub = await fetchSubscriberRow(email).catch(() => null);
    if (sub) {
      // R3-M02-011: Revocar igualmente el token entrante al reutilizar cookie existente
      await revokeSecureToken(token).catch(() => {});
      return NextResponse.json({ success: true, subscriber: sub });
    }
  }

  const subscriber = await fetchSubscriberRow(email);
  if (!subscriber) {
    return NextResponse.json(
      { success: false, error: 'Tu suscripción no está activa o fue dada de baja. Suscríbete de nuevo o crea una cuenta.' },
      { status: 401 }
    );
  }

  const consumed = await consumeSecureToken(email, token);
  if (!consumed) {
    return NextResponse.json(
      { success: false, error: 'Enlace de acceso no válido o caducado.' },
      { status: 401 }
    );
  }

  const response = NextResponse.json({ success: true, subscriber });
  response.cookies.set(MAGIC_SESSION_COOKIE, signMagicCookie(email), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.floor(MAGIC_SESSION_TTL_MS / 1000),
  });
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ success: true });
  response.cookies.set(MAGIC_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return response;
}
