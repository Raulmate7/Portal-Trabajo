import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { cacheInvalidateTag } from '@/lib/redis';
import { clearLocalDbQueryCache } from '@/lib/db';

export const dynamic = 'force-dynamic';

function safeCompareSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function isLoopbackRequest(request: NextRequest): boolean {
  const cfConnectingIp = (request.headers.get('cf-connecting-ip') || '').trim();
  if (cfConnectingIp) {
    return false;
  }
  const verifiedIp = (request.headers.get('x-verified-client-ip') || '').trim();
  if (verifiedIp && !LOOPBACK_IPS.has(verifiedIp)) {
    return false;
  }
  const realIp = (request.headers.get('x-real-ip') || '').trim();
  if (realIp && !LOOPBACK_IPS.has(realIp)) {
    return false;
  }
  const forwardedFor = (request.headers.get('x-forwarded-for') || '').trim();
  if (forwardedFor) {
    const ips = forwardedFor.split(',').map((ip) => ip.trim()).filter(Boolean);
    if (ips.some((ip) => !LOOPBACK_IPS.has(ip))) {
      return false;
    }
  }
  const host = (request.headers.get('host') || '').toLowerCase();
  return host.startsWith('127.0.0.1') || host.startsWith('localhost') || host.startsWith('[::1]');
}

export async function POST(request: NextRequest) {
  if (!isLoopbackRequest(request)) {
    return NextResponse.json({ error: 'Forbidden: loopback only' }, { status: 403 });
  }

  const expectedSecret = (process.env.CRON_SECRET || '').trim();
  if (!expectedSecret) {
    return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 503 });
  }

  const providedSecret =
    (request.headers.get('x-cron-secret') || '').trim() ||
    (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();

  if (!providedSecret || !safeCompareSecret(providedSecret, expectedSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { paths?: unknown; tags?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const rawPaths = Array.isArray(body.paths) ? body.paths : [];
  const rawTags = Array.isArray(body.tags) ? body.tags : [];

  const paths = rawPaths
    .filter((p): p is string => typeof p === 'string' && p.startsWith('/') && p.length <= 200)
    .slice(0, 50);

  const tags = rawTags
    .filter((t): t is string => typeof t === 'string' && /^[a-z0-9:_-]{1,80}$/i.test(t))
    .slice(0, 20);

  const revalidatedPaths: string[] = [];
  for (const path of paths) {
    revalidatePath(path);
    revalidatedPaths.push(path);
  }

  const revalidatedTags: string[] = [];
  clearLocalDbQueryCache();
  for (const tag of tags) {
    revalidateTag(tag);
    await cacheInvalidateTag(tag);
    revalidatedTags.push(tag);
  }

  if (revalidatedPaths.length === 0 && revalidatedTags.length === 0) {
    revalidatePath('/');
    revalidatedPaths.push('/');
  }

  return NextResponse.json({
    ok: true,
    revalidatedPaths,
    revalidatedTags,
    timestamp: new Date().toISOString(),
  });
}
