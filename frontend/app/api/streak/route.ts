import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { getClientIp, streakLimiter } from '@/lib/rate-limit';
import { resolveDomainSecret } from '@/lib/secrets';
import { getCurrentUser } from '@/lib/userAuth';

export const dynamic = 'force-dynamic';

const STREAK_COOKIE = 'portal_streak_sig';

interface ServerStreakState {
  lastVisitDate: string;
  count: number;
}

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
      return { lastVisitDate: parsed.lastVisitDate, count: Math.floor(parsed.count) };
    }
  } catch {}
  return null;
}

function computeNextStreak(existing: ServerStreakState | null, todayStr: string): {
  nextState: ServerStreakState;
  milestoneReached: boolean;
} {
  let nextState: ServerStreakState = { lastVisitDate: todayStr, count: 1 };
  let milestoneReached = false;

  if (existing && existing.lastVisitDate) {
    const lastMs = Date.parse(`${existing.lastVisitDate}T00:00:00Z`);
    const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
    const diffDays = Math.floor((todayMs - lastMs) / 86400000);

    if (diffDays <= 0) {
      nextState = existing;
    } else if (diffDays === 1) {
      nextState = { lastVisitDate: todayStr, count: existing.count + 1 };
      milestoneReached = [3, 7, 30].includes(nextState.count);
    } else {
      nextState = { lastVisitDate: todayStr, count: 1 };
    }
  }
  return { nextState, milestoneReached };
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
        'SELECT streak_count, streak_last_date FROM users WHERE id = $1 LIMIT 1',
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
        if (!baseState || Number(row.streak_count) > baseState.count || dbDate > baseState.lastVisitDate) {
          baseState = { count: Number(row.streak_count), lastVisitDate: dbDate };
        }
      }
    } catch {}
  }

  const { nextState, milestoneReached } = computeNextStreak(baseState, todayStr);

  if (user) {
    pool
      .query('UPDATE users SET streak_count = $1, streak_last_date = $2 WHERE id = $3', [
        nextState.count,
        nextState.lastVisitDate,
        user.id,
      ])
      .catch(() => {});
  }

  const response = NextResponse.json({
    count: nextState.count,
    lastVisitDate: nextState.lastVisitDate,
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
