import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';

import {
  createTrustedDeviceToken,
  parseTrustedDeviceToken,
  verifyTrustedDeviceToken,
} from '../lib/admin2fa';
import {
  createAdminSessionTokenPayload as createAdminSessionToken,
  verifyStrictAdminSessionToken as verifyAdminSessionToken,
  isUserAdminAccountPure as isUserAdminAccount,
} from '../lib/adminTokenPure';
import {
  createDoubleOptInToken,
  verifyDoubleOptInToken,
  DOI_TOKEN_TTL_MS,
} from '../lib/doiToken';

test('SEC-2026-021: rechaza admin_session legado de 3 partes y exige formato de 4 partes', () => {
  process.env.ADMIN_SESSION_SECRET = 'sec021_unit_test_secret_32bytes_min!!';
  const validToken = createAdminSessionToken(1);
  assert.equal(verifyAdminSessionToken(validToken), true);

  const ts = Date.now().toString();
  const jti = crypto.randomBytes(16).toString('hex');
  const legacySig = crypto
    .createHmac('sha256', process.env.ADMIN_SESSION_SECRET)
    .update(`admin_session:${ts}:${jti}`)
    .digest('hex');
  const legacyToken = `${ts}.${jti}.${legacySig}`;
  assert.equal(verifyAdminSessionToken(legacyToken), false);
});

test('SEC-2026-022: parseTrustedDeviceToken extrae deviceId y verifica revocación por época', () => {
  const secretKey = 'sec022_secret_key_for_device_tests_!!';
  const adminPassword = 'StrongPassword#2026';
  const nowMs = 1_700_000_000_000;
  const token = createTrustedDeviceToken({
    secretKey,
    adminPassword,
    version: 3,
    nowMs,
  });

  const parsed = parseTrustedDeviceToken(token);
  assert.ok(parsed);
  assert.equal(parsed.version, 3);
  assert.match(parsed.deviceId, /^[a-f0-9]{32}$/);

  assert.equal(
    verifyTrustedDeviceToken({
      token,
      secretKey,
      adminPassword,
      minVersion: 3,
      revokeBeforeMs: nowMs - 1000,
      nowMs: nowMs + 10_000,
    }),
    true
  );

  assert.equal(
    verifyTrustedDeviceToken({
      token,
      secretKey,
      adminPassword,
      minVersion: 4,
      revokeBeforeMs: 0,
      nowMs: nowMs + 10_000,
    }),
    false
  );
});

test('SEC-2026-026: isUserAdminAccount bloquea promoción por ADMIN_EMAIL sin emailVerified=true', () => {
  process.env.ADMIN_EMAIL = 'admin@portalempleoit.com';
  assert.equal(isUserAdminAccount('admin@portalempleoit.com', 'candidate', false), false);
  assert.equal(isUserAdminAccount('admin@portalempleoit.com', 'candidate', true), true);
  assert.equal(isUserAdminAccount('other@portalempleoit.com', 'admin', false), true);
});

test('SEC-2026-039: Double Opt-In token expira a las 48h y rechaza tokens antiguos o alterados', () => {
  const secret = 'doi_test_secret_32_characters_minimum!!';
  const email = 'Candidato@Example.com';
  const issuedAt = 1_700_000_000_000;
  const tok = createDoubleOptInToken(email, issuedAt, secret);

  assert.deepEqual(
    verifyDoubleOptInToken('candidato@example.com', tok, issuedAt + 60_000, secret),
    { valid: true }
  );

  // Expirado tras 48h + 1ms
  assert.deepEqual(
    verifyDoubleOptInToken(email, tok, issuedAt + DOI_TOKEN_TTL_MS + 1, secret),
    { valid: false, reason: 'expired' }
  );

  // Otro correo rechazado
  assert.deepEqual(
    verifyDoubleOptInToken('other@example.com', tok, issuedAt + 60_000, secret),
    { valid: false, reason: 'invalid_sig' }
  );

  // Formato legado sin expiración rechazado
  const legacyHex = crypto.createHmac('sha256', secret).update('confirm:candidato@example.com').digest('hex');
  assert.deepEqual(
    verifyDoubleOptInToken(email, legacyHex, issuedAt + 1000, secret),
    { valid: false, reason: 'malformed' }
  );
});
