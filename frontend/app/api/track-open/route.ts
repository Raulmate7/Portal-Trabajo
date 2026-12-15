import crypto from 'crypto';
import pool from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { execLocalRedisCommands, trackOpenLimiter, getClientIp } from '@/lib/rate-limit';
import { isDuplicateTrackingEvent, verifyOpaqueTrackingToken, verifyTrackingSignature } from '@/lib/trackingAuth';

export const dynamic = 'force-dynamic';

const OPEN_DEDUP_WINDOW_MS = 60_000;
const recentOpens = new Map<string, number>();

function cleanupRecentOpens(now: number) {
  for (const [key, timestamp] of recentOpens.entries()) {
    if (now - timestamp > OPEN_DEDUP_WINDOW_MS) {
      recentOpens.delete(key);
    }
  }
}

async function isDuplicateOpen(dedupKey: string): Promise<boolean> {
  const hashedKey = crypto.createHash('sha256').update(dedupKey).digest('hex');
  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const res = await execLocalRedisCommands(redisUrl, [
        ['SET', `email_open:dedup:${hashedKey}`, '1', 'EX', '60', 'NX'],
      ]);
      if (res && res[0] === null) return true;
      if (res && res[0] === 'OK') return false;
    } catch {
      // Fallback en memoria si Redis no responde
    }
  }
  const now = Date.now();
  const lastOpen = recentOpens.get(hashedKey);
  if (lastOpen && now - lastOpen <= OPEN_DEDUP_WINDOW_MS) {
    return true;
  }
  recentOpens.set(hashedKey, now);
  if (recentOpens.size > 2000) {
    cleanupRecentOpens(now);
  }
  return false;
}

export async function GET(request: NextRequest) {
  // Retornar píxel 1x1 siempre
  const pixelBase64 = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const pixelBuffer = Buffer.from(pixelBase64, 'base64');
  const response = new NextResponse(pixelBuffer, {
    headers: {
      'Content-Type': 'image/gif',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0, post-check=0, pre-check=0',
      'Pragma': 'no-cache',
      'Expires': '0',
    },
  });

  const ip = getClientIp(request as any);
  const rateLimit = await trackOpenLimiter.limitAsync(ip);
  if (!rateLimit.success) {
    return response; // Si hay abuso, retornamos la imagen en silencio
  }

  // M09-031 / EIPD: Si el tracking individual está desactivado, devolver píxel sin registrar en Redis ni MySQL
  if (process.env.DISABLE_INDIVIDUAL_EMAIL_TRACKING === 'true') {
    return response;
  }

  // RGPD Art. 25 (Privacidad desde el diseño): Respetar señales DNT (Do Not Track) y Sec-GPC
  const dnt = request.headers.get('dnt') === '1' || request.headers.get('sec-gpc') === '1';
  if (dnt) {
    return response;
  }

  const { searchParams } = new URL(request.url);
  const opaqueToken = (searchParams.get('t') || '').trim();

  let email = '';
  let campaign = '';
  let isAuthorized = false;

  if (opaqueToken) {
    const payload = verifyOpaqueTrackingToken(opaqueToken);
    if (payload) {
      email = payload.email;
      campaign = payload.campaign;
      isAuthorized = true;
    }
  } else {
    email = (searchParams.get('email') || '').trim().toLowerCase();
    campaign = (searchParams.get('campaign') || '').trim();
    const sig = (searchParams.get('sig') || '').trim();
    const exp = (searchParams.get('exp') || '').trim();
    isAuthorized = verifyTrackingSignature(email, campaign, sig, '', exp);
  }

  // Validación estricta + firma HMAC obligatoria (SEC-042, M09-025)
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 255;
  const campaignValid = /^[a-zA-Z0-9\-_]{1,60}$/.test(campaign);

  if (isAuthorized && emailValid && campaignValid) {
    const dedupKey = `${email}:${campaign}`;
    // M09-025: delega ventana recentOpens compartida en Redis/RAM
    if (await isDuplicateTrackingEvent('open', dedupKey, 60)) {
      return response;
    }

    const client = await pool.connect();
    try {
      await client.query(
        'INSERT INTO email_tracking (email, campaign) VALUES ($1, $2)',
        [email, campaign]
      );
      const safeLogCamp = campaign.replace(/[\r\n\x00-\x1f]/g, '');
      console.log(`📈 Email open tracked in campaign ${safeLogCamp}`);
    } catch (error) {
      console.error('Error logging email track-open:', error);
    } finally {
      client.release();
    }
  }

  return response;
}
