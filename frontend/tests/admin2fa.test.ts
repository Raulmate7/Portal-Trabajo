import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAdmin2faChallenge,
  createTrustedDeviceToken,
  decodeBase32,
  generateTotpCode,
  TRUSTED_DEVICE_TTL_MS,
  verifyAdmin2faChallenge,
  verifyTotpCode,
  verifyTrustedDeviceToken,
} from '../lib/admin2fa';

// RFC 6238 SHA-1 test vector ("12345678901234567890" en Base32)
const RFC_SECRET_B32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const APP_SECRET = 'test_admin_session_secret_32chars_min';

test('RFC 6238 Base32 decode y vector TOTP oficial', () => {
  const decoded = decodeBase32(RFC_SECRET_B32).toString('utf8');
  assert.equal(decoded, '12345678901234567890');

  // En t=59s RFC 6238 SHA-1 da 94287082 -> 6 dígitos = 287082
  const code = generateTotpCode(RFC_SECRET_B32, 59_000);
  assert.equal(code, '287082');

  // Tolerancia de ±1 ventana (30s)
  assert.equal(verifyTotpCode(RFC_SECRET_B32, '287082', 1, 59_000).valid, true);
  assert.equal(verifyTotpCode(RFC_SECRET_B32, '287082', 1, 75_000).valid, true);
  assert.equal(verifyTotpCode(RFC_SECRET_B32, '287082', 1, 150_000).valid, false);
});

test('OTP Telegram: aprueba código correcto una sola vez y bloquea replay', async () => {
  const now = 1_700_000_000_000;
  const challenge = createAdmin2faChallenge(APP_SECRET, now);

  const ok = await verifyAdmin2faChallenge({
    challengeToken: challenge.challengeToken,
    code: challenge.otpCode,
    secretKey: APP_SECRET,
    totpSecret: RFC_SECRET_B32,
    nowMs: now + 10_000,
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.method, 'telegram');

  const replay = await verifyAdmin2faChallenge({
    challengeToken: challenge.challengeToken,
    code: challenge.otpCode,
    secretKey: APP_SECRET,
    totpSecret: RFC_SECRET_B32,
    nowMs: now + 15_000,
  });
  assert.equal(replay.valid, false);
  assert.equal(replay.reason, 'already_used');
});

test('Bloquea reto tras 3 códigos incorrectos aunque luego se envíe el bueno', async () => {
  const now = 1_700_000_100_000;
  const challenge = createAdmin2faChallenge(APP_SECRET, now);
  const wrongCode = challenge.otpCode === '000000' ? '111111' : '000000';

  const a1 = await verifyAdmin2faChallenge({
    challengeToken: challenge.challengeToken,
    code: wrongCode,
    secretKey: APP_SECRET,
    nowMs: now + 1000,
  });
  assert.equal(a1.valid, false);
  assert.equal(a1.attemptsRemaining, 2);

  const a2 = await verifyAdmin2faChallenge({
    challengeToken: challenge.challengeToken,
    code: wrongCode,
    secretKey: APP_SECRET,
    nowMs: now + 2000,
  });
  assert.equal(a2.valid, false);
  assert.equal(a2.attemptsRemaining, 1);

  const a3 = await verifyAdmin2faChallenge({
    challengeToken: challenge.challengeToken,
    code: wrongCode,
    secretKey: APP_SECRET,
    nowMs: now + 3000,
  });
  assert.equal(a3.valid, false);
  assert.equal(a3.attemptsRemaining, 0);

  const afterLock = await verifyAdmin2faChallenge({
    challengeToken: challenge.challengeToken,
    code: challenge.otpCode,
    secretKey: APP_SECRET,
    nowMs: now + 4000,
  });
  assert.equal(afterLock.valid, false);
  assert.equal(afterLock.reason, 'already_used');
});

test('Respaldo TOTP funciona si Telegram falla y evita reuso en la misma ventana', async () => {
  const now = 1_700_000_200_000;
  const challenge1 = createAdmin2faChallenge(APP_SECRET, now);
  const totpCode = generateTotpCode(RFC_SECRET_B32, now);

  const backupOk = await verifyAdmin2faChallenge({
    challengeToken: challenge1.challengeToken,
    code: totpCode,
    secretKey: APP_SECRET,
    totpSecret: RFC_SECRET_B32,
    nowMs: now,
  });
  assert.equal(backupOk.valid, true);
  assert.equal(backupOk.method, 'totp');

  // Reusar exactamente el mismo TOTP en un segundo reto dentro de la misma ventana debe rechazarse
  const challenge2 = createAdmin2faChallenge(APP_SECRET, now + 5000);
  const totpReplay = await verifyAdmin2faChallenge({
    challengeToken: challenge2.challengeToken,
    code: totpCode,
    secretKey: APP_SECRET,
    totpSecret: RFC_SECRET_B32,
    nowMs: now + 5000,
  });
  assert.equal(totpReplay.valid, false);
  assert.equal(totpReplay.reason, 'totp_replayed');
});

test('Rechaza firma manipulada o reto caducado', async () => {
  const now = 1_700_000_300_000;
  const challenge = createAdmin2faChallenge(APP_SECRET, now);
  const lastChar = challenge.challengeToken.endsWith('f') ? '0' : 'f';
  const tampered = `${challenge.challengeToken.slice(0, -1)}${lastChar}`;

  const badSig = await verifyAdmin2faChallenge({
    challengeToken: tampered,
    code: challenge.otpCode,
    secretKey: APP_SECRET,
    nowMs: now + 1000,
  });
  assert.equal(badSig.valid, false);
  assert.equal(badSig.reason, 'invalid_signature');

  const expired = await verifyAdmin2faChallenge({
    challengeToken: challenge.challengeToken,
    code: challenge.otpCode,
    secretKey: APP_SECRET,
    nowMs: now + 6 * 60 * 1000,
  });
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, 'expired');
});

test('Dispositivo de confianza válido 30 días y revocable por caducidad, versión o cambio de clave', () => {
  const now = 1_700_000_400_000;
  const pwd = 'super_secret_admin_password';
  const token = createTrustedDeviceToken({
    secretKey: APP_SECRET,
    adminPassword: pwd,
    version: 1,
    nowMs: now,
  });

  // Válido en el día 29
  assert.equal(
    verifyTrustedDeviceToken({
      token,
      secretKey: APP_SECRET,
      adminPassword: pwd,
      minVersion: 1,
      revokeBeforeMs: 0,
      nowMs: now + 29 * 24 * 60 * 60 * 1000,
    }),
    true
  );

  // Caducado tras 30 días
  assert.equal(
    verifyTrustedDeviceToken({
      token,
      secretKey: APP_SECRET,
      adminPassword: pwd,
      minVersion: 1,
      revokeBeforeMs: 0,
      nowMs: now + TRUSTED_DEVICE_TTL_MS + 1000,
    }),
    false
  );

  // Inválido si cambia ADMIN_PASSWORD
  assert.equal(
    verifyTrustedDeviceToken({
      token,
      secretKey: APP_SECRET,
      adminPassword: 'new_rotated_password',
      minVersion: 1,
      revokeBeforeMs: 0,
      nowMs: now + 1000,
    }),
    false
  );

  // Inválido si sube session_version o revokeAllAdminSessions
  assert.equal(
    verifyTrustedDeviceToken({
      token,
      secretKey: APP_SECRET,
      adminPassword: pwd,
      minVersion: 2,
      revokeBeforeMs: 0,
      nowMs: now + 1000,
    }),
    false
  );
  assert.equal(
    verifyTrustedDeviceToken({
      token,
      secretKey: APP_SECRET,
      adminPassword: pwd,
      minVersion: 1,
      revokeBeforeMs: now,
      nowMs: now + 1000,
    }),
    false
  );
});

test('M10-009: cierra reto 2FA en el 3.er intento ante totp_replayed y bloquea el 4.º intento', async () => {
  const now = 1_780_200_000_000;
  const challengeA = createAdmin2faChallenge(APP_SECRET, now);
  const challengeB = createAdmin2faChallenge(APP_SECRET, now);
  const totpValid = generateTotpCode(RFC_SECRET_B32, now);

  // Consumir paso TOTP actual con challengeA
  const resA = await verifyAdmin2faChallenge({
    challengeToken: challengeA.challengeToken,
    code: totpValid,
    secretKey: APP_SECRET,
    totpSecret: RFC_SECRET_B32,
    nowMs: now,
  });
  assert.equal(resA.valid, true);

  // En challengeB: 2 códigos inválidos + 3.er intento con TOTP repetido -> totp_replayed & remaining 0
  const b1 = await verifyAdmin2faChallenge({
    challengeToken: challengeB.challengeToken,
    code: '000001',
    secretKey: APP_SECRET,
    totpSecret: RFC_SECRET_B32,
    nowMs: now,
  });
  assert.equal(b1.valid, false);
  const b2 = await verifyAdmin2faChallenge({
    challengeToken: challengeB.challengeToken,
    code: '000002',
    secretKey: APP_SECRET,
    totpSecret: RFC_SECRET_B32,
    nowMs: now,
  });
  assert.equal(b2.valid, false);
  const b3 = await verifyAdmin2faChallenge({
    challengeToken: challengeB.challengeToken,
    code: totpValid,
    secretKey: APP_SECRET,
    totpSecret: RFC_SECRET_B32,
    nowMs: now,
  });
  assert.equal(b3.valid, false);
  assert.equal(b3.reason, 'totp_replayed');
  assert.equal(b3.attemptsRemaining, 0);

  // 4.º intento incluso con OTP de Telegram válido debe devolver already_used
  const b4 = await verifyAdmin2faChallenge({
    challengeToken: challengeB.challengeToken,
    code: challengeB.otpCode,
    secretKey: APP_SECRET,
    totpSecret: RFC_SECRET_B32,
    nowMs: now,
  });
  assert.equal(b4.valid, false);
  assert.equal(b4.reason, 'already_used');
});
