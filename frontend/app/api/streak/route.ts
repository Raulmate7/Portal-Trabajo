import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { getClientIp, streakLimiter } from '@/lib/rate-limit';
import { resolveDomainSecret } from '@/lib/secrets';
import { getCurrentUser } from '@/lib/userAuth';

export const dynamic = 'force-dynamic';

import { computeNextStreak, ServerStreakState } from '@/lib/streakPure';

const STREAK_COOKIE = 'portal_streak_sig';

function getMadridTodayDate(): string {
  // CAND-035: Cálculo diario en zona horaria Europe/Madrid (YYYY-MM-DD)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getStreakSecret(): string {
  // SEC-2026-019: secreto dedicado para la cookie anónima de racha (nunca ADMIN_SESSION_SECRET)
  return resolveDomainSecret('streak_cookie', ['STREAK_COOKIE_SECRET']);
}

function signState(state: ServerStreakState): string {
  const payload = Buffer.from(JSON.stringify(state), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getStreakSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyState(raw: string | undefined): ServerStreakState | null {
  if (!raw || !raw.includes('.')) return null;
  const [payload, sig] = raw.split('.', 2);
  if (!payload || !sig) return null;

  const expected = crypto.createHmac('sha256', getStreakSecret()).update(payload).digest('hex');
  if (sig.length !== expected.length || !/^[0-9a-f]+$/i.test(sig)) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'))) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (
      parsed &&
      typeof parsed.lastVisitDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(parsed.lastVisitDate) &&
      typeof parsed.count === 'number' &&
      parsed.count >= 1 &&
      parsed.count <= 3650
    ) {
      const lastFreezeDate =
        typeof parsed.lastFreezeDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.lastFreezeDate)
          ? parsed.lastFreezeDate
          : undefined;
      return { lastVisitDate: parsed.lastVisitDate, count: Math.floor(parsed.count), lastFreezeDate };
    }
  } catch {}
  return null;
}

export async function GET(request: NextRequest) {
  const cookieState = verifyState(request.cookies.get(STREAK_COOKIE)?.value);
  const user = await getCurrentUser().catch(() => null);
  let baseState: ServerStreakState | null = cookieState;

  if (user) {
    try {
      const res = await pool.query(
        'SELECT streak_count, streak_last_date, streak_freeze_used_at FROM users WHERE id = $1 LIMIT 1',
        [user.id]
      );
      const row = res.rows?.[0];
      if (row && Number(row.streak_count || 0) > 0 && row.streak_last_date) {
        const dbDate =
          typeof row.streak_last_date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(row.streak_last_date)
            ? row.streak_last_date.slice(0, 10)
            : new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
                new Date(row.streak_last_date)
              );
        const freezeDate = row.streak_freeze_used_at
          ? (typeof row.streak_freeze_used_at === 'string'
              ? row.streak_freeze_used_at.slice(0, 10)
              : new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
                  new Date(row.streak_freeze_used_at)
                ))
          : undefined;
        if (!baseState || Number(row.streak_count) > baseState.count || dbDate > baseState.lastVisitDate) {
          baseState = { count: Number(row.streak_count), lastVisitDate: dbDate, lastFreezeDate: freezeDate };
        }
      }
    } catch {}
  }

  return NextResponse.json(
    {
      count: baseState?.count ?? 0,
      lastVisitDate: baseState?.lastVisitDate ?? null,
      lastFreezeDate: baseState?.lastFreezeDate ?? null,
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const rl = await streakLimiter.limitAsync(`streak_${ip}`);
  if (!rl.success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const todayStr = getMadridTodayDate();
  const cookieState = verifyState(request.cookies.get(STREAK_COOKIE)?.value);
  const user = await getCurrentUser().catch(() => null);

  let baseState: ServerStreakState | null = cookieState;

  if (user) {
    try {
      const res = await pool.query(
        'SELECT streak_count, streak_last_date, streak_freeze_used_at FROM users WHERE id = $1 LIMIT 1',
        [user.id]
      );
      const row = res.rows?.[0];
      if (row && Number(row.streak_count || 0) > 0 && row.streak_last_date) {
        const dbDate =
          typeof row.streak_last_date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(row.streak_last_date)
            ? row.streak_last_date.slice(0, 10)
            : new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Europe/Madrid',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
              }).format(new Date(row.streak_last_date));
        const freezeDate = row.streak_freeze_used_at
          ? (typeof row.streak_freeze_used_at === 'string'
              ? row.streak_freeze_used_at.slice(0, 10)
              : new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
                  new Date(row.streak_freeze_used_at)
                ))
          : undefined;
        if (!baseState || Number(row.streak_count) > baseState.count || dbDate > baseState.lastVisitDate) {
          baseState = { count: Number(row.streak_count), lastVisitDate: dbDate, lastFreezeDate: freezeDate };
        }
      }
    } catch {}
  }

  const { nextState, milestoneReached, freezeUsed } = computeNextStreak(baseState, todayStr);

  if (user) {
    pool
      .query(
        'UPDATE users SET streak_count = $1, streak_last_date = $2, streak_freeze_used_at = COALESCE($3, streak_freeze_used_at) WHERE id = $4',
        [nextState.count, nextState.lastVisitDate, nextState.lastFreezeDate || null, user.id]
      )
      .catch(() => {});
  }

  const response = NextResponse.json({
    count: nextState.count,
    lastVisitDate: nextState.lastVisitDate,
    lastFreezeDate: nextState.lastFreezeDate || null,
    freezeUsed,
    milestoneReached,
  });

  // CAND-035: Emitir cookie funcional solo si el usuario tiene sesión o ha aceptado preferencias funcionales
  const hasConsentHeader = request.headers.get('x-streak-consent') === '1';
  if (user || hasConsentHeader || request.cookies.get(STREAK_COOKIE)) {
    response.cookies.set(STREAK_COOKIE, signState(nextState), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 90 * 24 * 60 * 60,
    });
  }

  return response;
}

export async function DELETE(request: NextRequest) {
  const clearReminder = request.nextUrl.searchParams.get('reminder') === '1';
  if (clearReminder) {
    const user = await getCurrentUser().catch(() => null);
    if (user?.email) {
      await pool
        .query('UPDATE subscribers SET streak_reminder_enabled = FALSE WHERE email = $1', [
          user.email.trim().toLowerCase(),
        ])
        .catch(() => {});
    }
    return NextResponse.json(
      { cleared: true, reminderDisabled: Boolean(user?.email) },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const response = NextResponse.json(
    { cleared: true },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
  const expiredOpts = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  };
  response.cookies.set(STREAK_COOKIE, '', expiredOpts);
  response.cookies.set(`__Host-${STREAK_COOKIE}`, '', expiredOpts);
  return response;
}
