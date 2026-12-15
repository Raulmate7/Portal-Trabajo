import crypto from 'crypto';
import { execLocalRedisCommands } from './rate-limit';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const MAX_CHALLENGE_ATTEMPTS = 3;
const CHALLENGE_TTL_SECONDS = 5 * 60;
const TOTP_STEP_SECONDS = 30;
export const TRUSTED_DEVICE_TTL_DAYS = 30;
export const TRUSTED_DEVICE_TTL_MS = TRUSTED_DEVICE_TTL_DAYS * 24 * 60 * 60 * 1000;
export const TRUSTED_DEVICE_TTL_SECONDS = TRUSTED_DEVICE_TTL_DAYS * 24 * 60 * 60;

interface LocalChallengeState {
  attempts: number;
  used: boolean;
  expiresAt: number;
}

const localChallenges = new Map<string, LocalChallengeState>();
const localUsedTotpSteps = new Map<number, number>();

function cleanupLocalMaps(nowMs: number): void {
  if (localChallenges.size > 50) {
    for (const [key, state] of localChallenges.entries()) {
      if (state.expiresAt < nowMs) localChallenges.delete(key);
    }
  }
  if (localUsedTotpSteps.size > 50) {
    for (const [step, exp] of localUsedTotpSteps.entries()) {
      if (exp < nowMs) localUsedTotpSteps.delete(step);
    }
  }
}

export function decodeBase32(rawSecret: string): Buffer {
  const clean = rawSecret.toUpperCase().replace(/[\s=-]+/g, '');
  if (!clean) {
    throw new Error('Secreto Base32 vacío');
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error(`Carácter Base32 inválido: ${ch}`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Genera código TOTP RFC 6238 (SHA-1, 6 dígitos, paso 30s) compatible con Google Authenticator, Aegis y Apple Passwords.
 */
export function generateTotpCode(
  secretBase32: string,
  timestampMs: number = Date.now(),
  periodSec: number = TOTP_STEP_SECONDS,
  digits: number = 6
): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / periodSec);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  candidateCode: string,
  windowSteps: number = 1,
  timestampMs: number = Date.now()
): { valid: boolean; step: number | null } {
  const cleanCode = candidateCode.replace(/[\s-]+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false, step: null };
  }

  const baseStep = Math.floor(timestampMs / 1000 / TOTP_STEP_SECONDS);
  const candidateBuf = Buffer.from(cleanCode, 'utf8');

  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const stepTimestampMs = (baseStep + offset) * TOTP_STEP_SECONDS * 1000;
    const expected = generateTotpCode(secretBase32, stepTimestampMs, TOTP_STEP_SECONDS, 6);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(candidateBuf, expectedBuf)
    ) {
      return { valid: true, step: baseStep + offset };
    }
  }

  return { valid: false, step: null };
}

export function get2faCapabilities(): { enabled: boolean; telegramReady: boolean; totpReady: boolean } {
  const telegramReady = Boolean(
    process.env.TELEGRAM_TOKEN?.trim() && process.env.TELEGRAM_ADMIN_ID?.trim()
  );
  const totpSecret = process.env.ADMIN_TOTP_SECRET?.trim() || '';
  let totpReady = false;
  if (totpSecret.length >= 16) {
    try {
      totpReady = decodeBase32(totpSecret).length >= 10;
    } catch {
      totpReady = false;
    }
  }
  return {
    enabled: telegramReady || totpReady,
    telegramReady,
    totpReady,
  };
}

export function createAdmin2faChallenge(
  secretKey: string,
  nowMs: number = Date.now()
): { challengeToken: string; otpCode: string; challengeId: string; expiresAt: number } {
  const challengeId = crypto.randomBytes(16).toString('hex');
  const expiresAt = nowMs + CHALLENGE_TTL_SECONDS * 1000;
  const otpCode = String(crypto.randomInt(100000, 1000000));

  const otpHash = crypto
    .createHmac('sha256', secretKey)
    .update(`admin_2fa_otp:${challengeId}:${otpCode}`)
    .digest('hex');

  const sig = crypto
    .createHmac('sha256', secretKey)
    .update(`admin_2fa_challenge:${challengeId}:${expiresAt}:${otpHash}`)
    .digest('hex');

  cleanupLocalMaps(nowMs);
  localChallenges.set(challengeId, { attempts: 0, used: false, expiresAt });

  return {
    challengeToken: `${challengeId}.${expiresAt}.${otpHash}.${sig}`,
    otpCode,
    challengeId,
    expiresAt,
  };
}

export async function sendTelegramAdmin2faCode(otpCode: string): Promise<boolean> {
  const token = process.env.TELEGRAM_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_ADMIN_ID?.trim();
  if (!token || !chatId) return false;

  const text =
    `🔐 <b>Código 2FA de Administración</b>\n\n` +
    `Código: <code>${otpCode}</code>\n` +
    `Validez: 5 minutos (máx. 3 intentos, uso único).\n\n` +
    `<i>Si no has intentado entrar al panel ahora, revisa o cambia ADMIN_PASSWORD.</i>`;

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(4500),
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function notifyTelegramBackupTotpUsed(): Promise<void> {
  const token = process.env.TELEGRAM_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_ADMIN_ID?.trim();
  if (!token || !chatId) return;

  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: '🛡️ <b>Acceso admin completado con respaldo TOTP</b>\nSe utilizó el código de tu app autenticadora para abrir sesión en el panel.',
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(3000),
      cache: 'no-store',
    });
  } catch {
    // Notificación best-effort si Telegram vuelve a estar disponible
  }
}

async function isChallengeUsed(challengeId: string): Promise<boolean> {
  const local = localChallenges.get(challengeId);
  if (local?.used) return true;

  const isProdFailClosed =
    process.env.NODE_ENV === 'production' && process.env.RATE_LIMIT_FAIL_CLOSED !== 'false';
  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const [exists] = await execLocalRedisCommands(redisUrl, [
        ['EXISTS', `admin:2fa:used:${challengeId}`],
      ]);
      if (Number(exists) === 1) return true;
      return false;
    } catch {
      if (isProdFailClosed) {
        return true;
      }
    }
  } else if (isProdFailClosed) {
    return true;
  }
  return false;
}

async function incrementChallengeAttempts(challengeId: string, expiresAt: number): Promise<number> {
  const state = localChallenges.get(challengeId) || { attempts: 0, used: false, expiresAt };
  state.attempts += 1;
  localChallenges.set(challengeId, state);

  const isProdFailClosed =
    process.env.NODE_ENV === 'production' && process.env.RATE_LIMIT_FAIL_CLOSED !== 'false';
  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const key = `admin:2fa:attempts:${challengeId}`;
      const [count] = await execLocalRedisCommands(redisUrl, [
        ['INCR', key],
        ['EXPIRE', key, String(CHALLENGE_TTL_SECONDS)],
      ]);
      const redisAttempts = Number(count || state.attempts);
      return Math.max(state.attempts, redisAttempts);
    } catch {
      if (isProdFailClosed) {
        return MAX_CHALLENGE_ATTEMPTS + 1;
      }
    }
  } else if (isProdFailClosed) {
    return MAX_CHALLENGE_ATTEMPTS + 1;
  }
  return state.attempts;
}

async function claimChallengeUsed(challengeId: string, expiresAt: number): Promise<boolean> {
  const state = localChallenges.get(challengeId) || { attempts: 0, used: false, expiresAt };
  if (state.used) return false;

  const isProdFailClosed =
    process.env.NODE_ENV === 'production' && process.env.RATE_LIMIT_FAIL_CLOSED !== 'false';
  const redisUrl = process.env.REDIS_URL;

  if (redisUrl) {
    try {
      const [res] = await execLocalRedisCommands(redisUrl, [
        ['SET', `admin:2fa:used:${challengeId}`, '1', 'EX', String(CHALLENGE_TTL_SECONDS), 'NX'],
      ]);
      if (res !== 'OK') return false;
    } catch (err) {
      if (isProdFailClosed) {
        console.error('[admin2fa] Redis inaccesible en claimChallengeUsed (fail-closed):', err);
        return false;
      }
    }
  } else if (isProdFailClosed) {
    console.error('[admin2fa] REDIS_URL ausente en producción para claimChallengeUsed (fail-closed).');
    return false;
  }

  state.used = true;
  localChallenges.set(challengeId, state);
  return true;
}

async function claimTotpStep(step: number, nowMs: number): Promise<boolean> {
  const exp = localUsedTotpSteps.get(step);
  if (exp && exp >= nowMs) return false;

  const isProdFailClosed =
    process.env.NODE_ENV === 'production' && process.env.RATE_LIMIT_FAIL_CLOSED !== 'false';
  const redisUrl = process.env.REDIS_URL;

  if (redisUrl) {
    try {
      const [res] = await execLocalRedisCommands(redisUrl, [
        ['SET', `admin:totp:used:${step}`, '1', 'EX', '90', 'NX'],
      ]);
      if (res !== 'OK') return false;
    } catch (err) {
      if (isProdFailClosed) {
        console.error('[admin2fa] Redis inaccesible en claimTotpStep (fail-closed):', err);
        return false;
      }
    }
  } else if (isProdFailClosed) {
    console.error('[admin2fa] REDIS_URL ausente en producción para claimTotpStep (fail-closed).');
    return false;
  }

  localUsedTotpSteps.set(step, nowMs + 90_000);
  return true;
}

export async function verifyAdmin2faChallenge(params: {
  challengeToken: string;
  code: string;
  secretKey: string;
  totpSecret?: string;
  nowMs?: number;
}): Promise<{ valid: boolean; method?: 'telegram' | 'totp'; reason?: string; attemptsRemaining?: number }> {
  const nowMs = params.nowMs ?? Date.now();
  const { challengeToken, secretKey, totpSecret } = params;

  if (!challengeToken || typeof challengeToken !== 'string') {
    return { valid: false, reason: 'invalid_challenge' };
  }

  const parts = challengeToken.split('.');
  if (parts.length !== 4) {
    return { valid: false, reason: 'invalid_challenge' };
  }

  const [challengeId, expiresAtStr, otpHash, sig] = parts;
  const expiresAt = Number(expiresAtStr);
  if (
    !/^[a-f0-9]{32}$/.test(challengeId) ||
    !Number.isFinite(expiresAt) ||
    !/^[a-f0-9]{64}$/.test(otpHash) ||
    !/^[a-f0-9]{64}$/.test(sig)
  ) {
    return { valid: false, reason: 'invalid_challenge' };
  }

  const expectedSig = crypto
    .createHmac('sha256', secretKey)
    .update(`admin_2fa_challenge:${challengeId}:${expiresAtStr}:${otpHash}`)
    .digest('hex');

  if (
    sig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expectedSig, 'utf8'))
  ) {
    return { valid: false, reason: 'invalid_signature' };
  }

  if (nowMs > expiresAt) {
    return { valid: false, reason: 'expired' };
  }

  if (await isChallengeUsed(challengeId)) {
    return { valid: false, reason: 'already_used', attemptsRemaining: 0 };
  }

  const normalizedCode = (params.code || '').replace(/[\s-]+/g, '');
  if (!/^\d{6}$/.test(normalizedCode)) {
    return { valid: false, reason: 'invalid_format' };
  }

  const attempts = await incrementChallengeAttempts(challengeId, expiresAt);
  if (attempts > MAX_CHALLENGE_ATTEMPTS) {
    await claimChallengeUsed(challengeId, expiresAt);
    return { valid: false, reason: 'max_attempts', attemptsRemaining: 0 };
  }

  const candidateOtpHash = crypto
    .createHmac('sha256', secretKey)
    .update(`admin_2fa_otp:${challengeId}:${normalizedCode}`)
    .digest('hex');

  let matchedMethod: 'telegram' | 'totp' | null = null;
  let matchedTotpStep: number | null = null;

  if (
    candidateOtpHash.length === otpHash.length &&
    crypto.timingSafeEqual(Buffer.from(candidateOtpHash, 'utf8'), Buffer.from(otpHash, 'utf8'))
  ) {
    matchedMethod = 'telegram';
  } else if (totpSecret && totpSecret.trim().length >= 16) {
    const totpCheck = verifyTotpCode(totpSecret, normalizedCode, 1, nowMs);
    if (totpCheck.valid && totpCheck.step !== null) {
      const stepClaimed = await claimTotpStep(totpCheck.step, nowMs);
      if (!stepClaimed) {
        const remaining = Math.max(0, MAX_CHALLENGE_ATTEMPTS - attempts);
        if (attempts >= MAX_CHALLENGE_ATTEMPTS || remaining === 0) {
          await claimChallengeUsed(challengeId, expiresAt);
        }
        return {
          valid: false,
          reason: 'totp_replayed',
          attemptsRemaining: remaining,
        };
      }
      matchedMethod = 'totp';
      matchedTotpStep = totpCheck.step;
    }
  }

  if (!matchedMethod) {
    const remaining = Math.max(0, MAX_CHALLENGE_ATTEMPTS - attempts);
    if (attempts >= MAX_CHALLENGE_ATTEMPTS || remaining === 0) {
      await claimChallengeUsed(challengeId, expiresAt);
    }
    return { valid: false, reason: 'invalid_code', attemptsRemaining: remaining };
  }

  const claimed = await claimChallengeUsed(challengeId, expiresAt);
  if (!claimed) {
    return { valid: false, reason: 'already_used', attemptsRemaining: 0 };
  }

  // Limpiar registro temporal de TOTP usado solo en memoria tras TTL automático
  void matchedTotpStep;
  return { valid: true, method: matchedMethod };
}

function getPasswordEpochTag(adminPassword: string): string {
  return crypto
    .createHash('sha256')
    .update(`trusted_pwd_epoch:${adminPassword}`)
    .digest('hex')
    .slice(0, 12);
}

/**
 * Emite un token firmado de dispositivo de confianza válido 30 días.
 * Vincula fecha, versión de seguridad global y huella de la contraseña actual.
 */
export function createTrustedDeviceToken(params: {
  secretKey: string;
  adminPassword: string;
  version: number;
  nowMs?: number;
}): string {
  const nowMs = params.nowMs ?? Date.now();
  const deviceId = crypto.randomBytes(16).toString('hex');
  const pwdTag = getPasswordEpochTag(params.adminPassword);
  const sig = crypto
    .createHmac('sha256', params.secretKey)
    .update(`admin_trusted:${nowMs}:${params.version}:${deviceId}:${pwdTag}`)
    .digest('hex');
  return `${nowMs}.${params.version}.${deviceId}.${sig}`;
}

export function parseTrustedDeviceToken(
  token: string | undefined | null
): { issuedAt: number; version: number; deviceId: string } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [tsStr, verStr, deviceId, sig] = parts;
  const issuedAt = Number(tsStr);
  const version = Number(verStr);
  if (
    !Number.isFinite(issuedAt) ||
    !Number.isFinite(version) ||
    !/^[a-f0-9]{32}$/.test(deviceId) ||
    !/^[a-f0-9]{64}$/.test(sig)
  ) {
    return null;
  }
  return { issuedAt, version, deviceId };
}

export function verifyTrustedDeviceToken(params: {
  token: string | undefined | null;
  secretKey: string;
  adminPassword: string;
  minVersion: number;
  revokeBeforeMs: number;
  nowMs?: number;
}): boolean {
  const { token, secretKey, adminPassword, minVersion, revokeBeforeMs } = params;
  const nowMs = params.nowMs ?? Date.now();
  if (!token || typeof token !== 'string') return false;

  const parts = token.split('.');
  if (parts.length !== 4) return false;

  const [tsStr, verStr, deviceId, sig] = parts;
  const issuedAt = Number(tsStr);
  const version = Number(verStr);
  if (
    !Number.isFinite(issuedAt) ||
    !Number.isFinite(version) ||
    !/^[a-f0-9]{32}$/.test(deviceId) ||
    !/^[a-f0-9]{64}$/.test(sig)
  ) {
    return false;
  }

  if (nowMs < issuedAt || nowMs - issuedAt > TRUSTED_DEVICE_TTL_MS) {
    return false;
  }
  if (issuedAt <= revokeBeforeMs || version < minVersion) {
    return false;
  }

  const pwdTag = getPasswordEpochTag(adminPassword);
  const expectedSig = crypto
    .createHmac('sha256', secretKey)
    .update(`admin_trusted:${tsStr}:${verStr}:${deviceId}:${pwdTag}`)
    .digest('hex');

  if (sig.length !== expectedSig.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expectedSig, 'utf8'));
}
