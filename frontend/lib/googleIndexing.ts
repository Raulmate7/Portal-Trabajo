import crypto from 'crypto';
import { BASE_URL } from './constants';
import { execLocalRedisCommands } from './rate-limit';

export interface IndexingResponse {
  success: boolean;
  message: string;
  skippedReason?: string;
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null;
const REDIS_OAUTH_KEY = 'indexing:google:oauth_token:v1';
const REDIS_QUEUE_KEY = 'indexing:google:queue:v1';
const DAILY_UPDATED_SOFT_LIMIT = 180;
const DAILY_TOTAL_HARD_LIMIT = 200;

export function isEligibleGoogleIndexingUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const base = new URL(BASE_URL);
    const isSameHost =
      parsed.hostname === base.hostname ||
      (process.env.NODE_ENV !== 'production' && parsed.hostname === 'localhost');
    if (!isSameHost) return false;
    if (parsed.search || parsed.hash) return false;
    return parsed.pathname.startsWith('/job/');
  } catch {
    return false;
  }
}

async function getGoogleIndexingAccessToken(credentialsJson: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessToken.expiresAt > now + 300) {
    return cachedAccessToken.token;
  }

  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const [raw] = await execLocalRedisCommands(redisUrl, [['GET', REDIS_OAUTH_KEY]]);
      if (typeof raw === 'string' && raw) {
        const parsed = JSON.parse(raw) as { token: string; expiresAt: number };
        if (parsed.token && parsed.expiresAt > now + 180) {
          cachedAccessToken = parsed;
          return parsed.token;
        }
      }
    } catch {}
  }

  const creds = JSON.parse(credentialsJson);
  const privateKey = creds.private_key;
  const clientEmail = creds.client_email;

  if (!privateKey || !clientEmail) {
    throw new Error('Formato de credenciales inválido. Faltan private_key o client_email.');
  }

  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/indexing',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };

  const base64UrlEncode = (str: string) =>
    Buffer.from(str)
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

  const unsignedToken = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(unsignedToken);
  const signature = sign
    .sign(privateKey, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const jwtToken = `${unsignedToken}.${signature}`;

  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwtToken,
    }),
    signal: AbortSignal.timeout(8000),
  });

  const tokenData = await tokenResponse.json();
  if (!tokenResponse.ok) {
    throw new Error(`Google OAuth error: ${JSON.stringify(tokenData)}`);
  }

  const accessToken = tokenData.access_token as string;
  const expiresIn = typeof tokenData.expires_in === 'number' ? tokenData.expires_in : 3300;
  cachedAccessToken = {
    token: accessToken,
    expiresAt: now + expiresIn,
  };

  if (redisUrl) {
    try {
      const ttl = Math.max(60, expiresIn - 120);
      await execLocalRedisCommands(redisUrl, [
        ['SET', REDIS_OAUTH_KEY, JSON.stringify(cachedAccessToken), 'EX', String(ttl)],
      ]);
    } catch {}
  }

  return accessToken;
}

export async function requestGoogleIndexing(
  url: string,
  type: 'URL_UPDATED' | 'URL_DELETED' = 'URL_UPDATED'
): Promise<IndexingResponse> {
  if (!isEligibleGoogleIndexingUrl(url)) {
    return {
      success: false,
      message: 'URL not eligible for Google Indexing API (must match BASE_URL /job/*)',
      skippedReason: 'ineligible_url',
    };
  }

  const credentialsJson = process.env.GOOGLE_INDEXING_CREDENTIALS;
  if (!credentialsJson) {
    console.warn('⚠️ Google Indexing API: GOOGLE_INDEXING_CREDENTIALS no está definida.');
    return { success: false, message: 'Credentials not configured in environment' };
  }

  const redisUrl = process.env.REDIS_URL;
  const urlHash = crypto.createHash('sha256').update(url).digest('hex').slice(0, 24);
  const dedupKey = `indexing:sent:${type}:${urlHash}`;
  const todayStr = new Date().toISOString().slice(0, 10);
  const quotaKey = `indexing:quota:${todayStr}`;

  let quotaReserved = false;

  if (redisUrl) {
    try {
      const [dedupSet, reservedQuotaRaw] = await execLocalRedisCommands(redisUrl, [
        ['SET', dedupKey, '1', 'EX', '21600', 'NX'],
        ['INCR', quotaKey],
        ['EXPIRE', quotaKey, '90000'],
      ]);
      if (dedupSet === null) {
        // Liberar reserva de cuota si la URL estaba deduplicada
        await execLocalRedisCommands(redisUrl, [['DECR', quotaKey]]).catch(() => {});
        return { success: true, message: 'Deduplicated recent indexing request', skippedReason: 'deduplicated' };
      }
      quotaReserved = true;
      const reservedQuota = parseInt(String(reservedQuotaRaw || '0'), 10) || 0;
      const maxAllowed = type === 'URL_DELETED' ? DAILY_TOTAL_HARD_LIMIT : DAILY_UPDATED_SOFT_LIMIT;
      if (reservedQuota > maxAllowed) {
        await execLocalRedisCommands(redisUrl, [
          ['DECR', quotaKey],
          ['DEL', dedupKey],
          ['RPUSH', REDIS_QUEUE_KEY, JSON.stringify({ url, type, queuedAt: new Date().toISOString() })],
          ['LTRIM', REDIS_QUEUE_KEY, '-1000', '-1'],
        ]).catch(() => {});
        quotaReserved = false;
        return {
          success: false,
          message: `Daily Google Indexing quota cap reached (${reservedQuota - 1}/${maxAllowed}); queued in Redis`,
          skippedReason: 'quota_exhausted',
        };
      }
    } catch {}
  }

  try {
    const accessToken = await getGoogleIndexingAccessToken(credentialsJson);

    const publishResponse = await fetch('https://indexing.googleapis.com/v3/urlNotifications:publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ url, type }),
      signal: AbortSignal.timeout(8000),
    });

    const publishData = await publishResponse.json();
    if (!publishResponse.ok) {
      throw new Error(`Google Indexing error: ${JSON.stringify(publishData)}`);
    }

    console.log(`✅ Google Indexing API: Notificación enviada (${type}) para ${url}`);
    return { success: true, message: 'URL successfully notified' };
  } catch (error: any) {
    if (redisUrl) {
      const rollbackCmds: string[][] = [['DEL', dedupKey]];
      if (quotaReserved) rollbackCmds.push(['DECR', quotaKey]);
      await execLocalRedisCommands(redisUrl, rollbackCmds).catch(() => {});
    }
    console.error('❌ Google Indexing API Error:', error.message || error);
    return { success: false, message: error.message || 'Unknown error' };
  }
}
