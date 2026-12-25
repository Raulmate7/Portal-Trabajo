import crypto from 'crypto';
import { BASE_URL } from './constants';
import { execLocalRedisCommands } from './rate-limit';

const PRIVATE_INDEXNOW_PREFIXES = [
  '/api/',
  '/admin',
  '/login',
  '/registro',
  '/recuperar-password',
  '/gracias',
  '/darse-de-baja',
  '/perfil',
  '/ofertas-guardadas',
  '/mi-perfil',
  '/empresa-dashboard',
  '/afiliados-empresa',
  '/offline',
  '/redirect/',
  '/ref/',
];

const BLOCKED_INDEXNOW_PARAMS = ['q', 'lang', 'sort', 'order', 'location', 'ubicacion', 'scope', 'modality', 'min_salary', 'max_salary', 'experience', 'date_range', 'with_salary', 'utm_source', 'utm_medium', 'utm_campaign', 'fbclid', 'gclid'];

export function filterCanonicalIndexNowUrls(urls: string[]): string[] {
  let parsedBase: URL;
  try {
    parsedBase = new URL(BASE_URL);
  } catch {
    return [];
  }

  const out: string[] = [];
  const seen = new Set<string>();
  const requireHttps = process.env.NODE_ENV === 'production' && parsedBase.protocol === 'https:';

  for (const raw of urls) {
    const u = (raw || '').trim();
    if (!u || seen.has(u)) continue;
    try {
      const parsed = new URL(u);
      if (parsed.hostname !== parsedBase.hostname) continue;
      if (requireHttps && parsed.protocol !== 'https:') continue;
      if (!requireHttps && parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      if (PRIVATE_INDEXNOW_PREFIXES.some((p) => parsed.pathname === p || parsed.pathname.startsWith(p))) continue;
      if (parsed.hash) continue;
      if (BLOCKED_INDEXNOW_PARAMS.some((param) => parsed.searchParams.has(param))) continue;
      seen.add(u);
      out.push(u);
      if (out.length >= 10000) break;
    } catch {}
  }
  return out;
}

export async function submitUrlsToIndexNow(
  urls: string[],
  options?: { retryDelayMs?: number }
): Promise<{ success: boolean; submitted: number; status?: number; message?: string }> {
  const cleanUrls = filterCanonicalIndexNowUrls(urls);
  if (cleanUrls.length === 0) {
    return { success: true, submitted: 0 };
  }

  const key = process.env.INDEXNOW_KEY?.trim();
  if (!key) {
    console.warn('⚠️ IndexNow: INDEXNOW_KEY no está definida. Saltando envío.');
    return { success: false, submitted: 0, message: 'INDEXNOW_KEY not configured' };
  }

  const redisUrl = process.env.REDIS_URL;
  let urlsToSend = cleanUrls;
  const dedupKeys: string[] = [];

  if (redisUrl) {
    try {
      const candidateKeys = cleanUrls.map(
        (u) => `indexnow:sent:${crypto.createHash('sha256').update(u).digest('hex').slice(0, 20)}`
      );
      const flags: unknown[] = [];
      const CHUNK_SIZE = 200;
      for (let i = 0; i < candidateKeys.length; i += CHUNK_SIZE) {
        const chunk = candidateKeys.slice(i, i + CHUNK_SIZE);
        const res = await execLocalRedisCommands(redisUrl, [['MGET', ...chunk]]);
        const arr = Array.isArray(res[0]) ? (res[0] as unknown[]) : res;
        flags.push(...arr);
      }
      urlsToSend = cleanUrls.filter((_u, i) => !flags[i]);
      cleanUrls.forEach((_u, i) => {
        if (!flags[i]) dedupKeys.push(candidateKeys[i]);
      });
    } catch {}
  }

  if (urlsToSend.length === 0) {
    return { success: true, submitted: 0, status: 200, message: 'All URLs deduplicated recently' };
  }

  const retryDelay = options?.retryDelayMs ?? 1500;

  try {
    const parsedBase = new URL(BASE_URL);
    const payload = {
      host: parsedBase.hostname,
      key,
      keyLocation: `${BASE_URL}/${key}.txt`,
      urlList: urlsToSend,
    };

    const postOnce = () =>
      fetch('https://api.indexnow.org/indexnow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });

    let res: Response;
    try {
      res = await postOnce();
      if (res.status === 429 || res.status === 502 || res.status === 503) {
        if (retryDelay > 0) await new Promise((r) => setTimeout(r, retryDelay));
        res = await postOnce();
      }
    } catch {
      if (retryDelay > 0) await new Promise((r) => setTimeout(r, retryDelay));
      res = await postOnce();
    }

    if (res.status === 200 || res.status === 202) {
      if (redisUrl && dedupKeys.length > 0) {
        try {
          await execLocalRedisCommands(
            redisUrl,
            dedupKeys.map((k) => ['SET', k, '1', 'EX', '7200'])
          );
        } catch {}
      }
      return { success: true, submitted: urlsToSend.length, status: res.status };
    }

    const text = await res.text().catch(() => '');
    console.warn(`⚠️ IndexNow HTTP ${res.status}: ${text}`);
    return {
      success: false,
      submitted: 0,
      status: res.status,
      message: text || `HTTP ${res.status}`,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('❌ IndexNow error:', msg);
    return { success: false, submitted: 0, message: msg };
  }
}
