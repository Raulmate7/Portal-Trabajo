import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { decryptReferralCode, encryptReferralCode } from '@/lib/referral';
import { actionsRateLimiter, getClientIp } from '@/lib/rate-limit';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const clientIp = getClientIp(request);
    const rl = await actionsRateLimiter.limitAsync(`ref_${clientIp}`);
    if (!rl.success) {
      return NextResponse.redirect(new URL('/', request.url));
    }

    const resolvedParams = await params;
    const { code } = resolvedParams;
    const cleanCode = (code || '').trim();

    let referrerEmail: string | null = null;
    let cookieCode = cleanCode;

    // R3-M02-016: Soportar códigos cortos opacos sin PII y mantener lectura legada ref_...
    if (/^[a-f0-9]{8,16}$/i.test(cleanCode)) {
      const client = await pool.connect();
      try {
        const res = await client.query(
          "SELECT email FROM subscribers WHERE referral_code = $1 AND is_active = TRUE AND (status IS NULL OR status != 'erased') LIMIT 1",
          [cleanCode.toLowerCase()]
        );
        const found = String(res.rows?.[0]?.email || '').trim().toLowerCase();
        if (found) {
          referrerEmail = found;
          cookieCode = encryptReferralCode(found);
        }
      } catch {} finally {
        client.release();
      }
    } else {
      referrerEmail = decryptReferralCode(cleanCode);
    }

    const refType = request.nextUrl.searchParams.get('type');
    const isB2B = refType === 'b2b';
    const targetPath = referrerEmail
      ? isB2B
        ? '/publicar-oferta?invited=1'
        : '/?invited=1'
      : '/';

    const response = NextResponse.redirect(new URL(targetPath, request.url));

    // Validar si el email decodificado es válido y guardar el código cifrado opaco en cookie HttpOnly (CAND-030)
    const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (referrerEmail && cookieCode && referrerEmail.length <= 254 && EMAIL_REGEX.test(referrerEmail)) {
      response.cookies.set('referrer_email', cookieCode, {
        maxAge: 7 * 24 * 60 * 60, // 7 días (SEC-056)
        path: '/',
        httpOnly: true, // Protegida contra robo o exfiltración por XSS (Vector 10)
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      });
    }

    return response;
  } catch (error) {
    console.error('Error en ruta de referidos:', error);
    return NextResponse.redirect(new URL('/', request.url));
  }
}
