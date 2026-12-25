import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import { cacheInvalidateTag } from '@/lib/redis';
import { clearLocalDbQueryCache } from '@/lib/db';
import { isStrictLoopbackRequest } from '@/lib/internalLoopback';
import { adminActionLimiter } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const SAFE_REVALIDATE_PATH_RE = /^\/(?!\/)(?!.*\.\.)[a-zA-Z0-9/_-]{0,190}$/;

function safeCompareSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!isStrictLoopbackRequest(request)) {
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
    const rl = await adminActionLimiter.limitKeyAsync('internal_revalidate_auth_fail:loopback');
    if (!rl.success) {
      return NextResponse.json({ error: 'Too many failed attempts' }, { status: 429 });
    }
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
    .filter((p): p is string => typeof p === 'string' && SAFE_REVALIDATE_PATH_RE.test(p))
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
