import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createTrustedDeviceToken,
  parseTrustedDeviceToken,
  verifyTrustedDeviceToken,
} from '../lib/admin2fa';
import {
  createAdminSessionTokenPayload,
  verifyStrictAdminSessionToken,
} from '../lib/adminTokenPure';

const SECRET = 'test_admin_session_secret_with_at_least_32_characters_long';
const ADMIN_PASS = 'super_secure_admin_password_2026!';

test('M10-027: token de sesión admin exige 4 partes y respeta session_version / revokeBeforeMs', () => {
  const prevSecret = process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_SESSION_SECRET = SECRET;
  try {
    const tok = createAdminSessionTokenPayload(2);
    const parts = tok.split('.');
    assert.equal(parts.length, 4);
    const issuedAt = Number(parts[0]);

    assert.equal(
      verifyStrictAdminSessionToken(tok, {
        minVersion: 2,
        revokeBeforeMs: 0,
      }),
      true
    );

    assert.equal(
      verifyStrictAdminSessionToken(tok, {
        minVersion: 3,
        revokeBeforeMs: 0,
      }),
      false
    );

    assert.equal(
      verifyStrictAdminSessionToken(tok, {
        minVersion: 2,
        revokeBeforeMs: issuedAt + 100,
      }),
      false
    );

    assert.equal(
      verifyStrictAdminSessionToken('legacy.1.sigonly', { minVersion: 1 }),
      false
    );
  } finally {
    if (prevSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = prevSecret;
  }
});

test('M10-027: parseTrustedDeviceToken y verifyTrustedDeviceToken validan época, versión y password', () => {
  const now = 1_780_000_000_000;
  const deviceTok = createTrustedDeviceToken({
    secretKey: SECRET,
    adminPassword: ADMIN_PASS,
    version: 1,
    nowMs: now,
  });
  const parsed = parseTrustedDeviceToken(deviceTok);
  assert.ok(parsed && /^[a-f0-9]{32}$/.test(parsed.deviceId));

  assert.equal(
    verifyTrustedDeviceToken({
      token: deviceTok,
      secretKey: SECRET,
      adminPassword: ADMIN_PASS,
      minVersion: 1,
      revokeBeforeMs: 0,
      nowMs: now + 60_000,
    }),
    true
  );

  assert.equal(
    verifyTrustedDeviceToken({
      token: deviceTok,
      secretKey: SECRET,
      adminPassword: 'different_password',
      minVersion: 1,
      revokeBeforeMs: 0,
      nowMs: now + 60_000,
    }),
    false
  );
});

const FRONTEND_ROOT = fs.existsSync(path.join(process.cwd(), 'app'))
  ? process.cwd()
  : path.join(process.cwd(), 'frontend');

test('M10-001/003/005/010/027: contratos de auth, Redis cache adminAuth, lote /api/admin/jobs y gestión de dispositivos', () => {
  const authRoute = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'api', 'admin', 'auth', 'route.ts'),
    'utf8'
  );
  assert.match(authRoute, /export async function GET/);
  assert.match(authRoute, /requireAdminSession\(\)/);
  assert.match(authRoute, /targetDeviceId/);
  assert.match(authRoute, /status:\s*401/);

  const adminAuthSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'lib', 'adminAuth.ts'),
    'utf8'
  );
  assert.match(adminAuthSrc, /admin:sec_state/);
  assert.match(adminAuthSrc, /admin:revoked_jti:/);
  assert.match(adminAuthSrc, /admin:trusted:/);
  assert.match(adminAuthSrc, /admin:trusted_touch:/);
  assert.match(adminAuthSrc, /listAdminTrustedDevicesAndAuditAsync/);
  assert.match(adminAuthSrc, /revokeAdminTrustedDeviceByIdAsync/);

  const adminJobsRoute = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app', 'api', 'admin', 'jobs', 'route.ts'),
    'utf8'
  );
  assert.match(adminJobsRoute, /adminJobModerationSchema/);
  assert.match(adminJobsRoute, /jobIds/);
  assert.match(adminJobsRoute, /moderation_status/);
  assert.match(adminJobsRoute, /moderation_notes/);
});
