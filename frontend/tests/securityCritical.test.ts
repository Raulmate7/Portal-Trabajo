import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getExpectedJobPlanAmountCents,
  getExpectedMarketReportAmountCents,
  isValidPaidAmount,
  MARKET_REPORT_PLANS,
  NEWSLETTER_SPONSOR_AMOUNT_CENTS,
  PREMIUM_CANDIDATE_AMOUNT_CENTS,
} from '../lib/pricingPlans';
import { verifyTurnstileToken } from '../lib/turnstile';

test('SEC-2026-029: isValidPaidAmount rejects zero, null, NaN, and underpaid totals', () => {
  assert.equal(isValidPaidAmount(0, MARKET_REPORT_PLANS.full.unitAmountCents), false);
  assert.equal(isValidPaidAmount(null, PREMIUM_CANDIDATE_AMOUNT_CENTS), false);
  assert.equal(isValidPaidAmount(undefined, NEWSLETTER_SPONSOR_AMOUNT_CENTS), false);
  assert.equal(isValidPaidAmount(Number.NaN, 900), false);
  assert.equal(isValidPaidAmount(-100, 900), false);
  assert.equal(isValidPaidAmount(998, MARKET_REPORT_PLANS.full.unitAmountCents), false);
  assert.equal(isValidPaidAmount(999, MARKET_REPORT_PLANS.full.unitAmountCents), true);
  assert.equal(isValidPaidAmount(4900, NEWSLETTER_SPONSOR_AMOUNT_CENTS), true);
  assert.equal(isValidPaidAmount(499, PREMIUM_CANDIDATE_AMOUNT_CENTS), true);
});

test('SEC-2026-029: pricing plan lookup is unified across checkouts and webhook', () => {
  assert.equal(getExpectedMarketReportAmountCents('full'), 999);
  assert.equal(getExpectedMarketReportAmountCents('enterprise'), 4900);
  assert.equal(getExpectedJobPlanAmountCents('destacado_basico'), 900);
  assert.equal(getExpectedJobPlanAmountCents('destacado_pro'), 1900);
  assert.equal(getExpectedJobPlanAmountCents('destacado_30d'), 1900);
  assert.equal(getExpectedJobPlanAmountCents('destacado_enterprise'), 4900);
});

test('SEC-2026-015: verifyTurnstileToken fails closed in production when secret is missing', async () => {
  const prevSecret = process.env.TURNSTILE_SECRET_KEY;
  const prevEnv = process.env.NODE_ENV;
  const prevBypass = process.env.TURNSTILE_BYPASS_DEV;

  try {
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.TURNSTILE_BYPASS_DEV;

    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const prodResult = await verifyTurnstileToken('any-token', '198.51.100.1');
    assert.equal(prodResult, false);

    (process.env as Record<string, string | undefined>).NODE_ENV = 'development';
    assert.equal(await verifyTurnstileToken('any-token', '198.51.100.1'), false);

    process.env.TURNSTILE_BYPASS_DEV = 'true';
    assert.equal(await verifyTurnstileToken('any-token', '198.51.100.1'), true);
  } finally {
    if (prevSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = prevSecret;
    if (prevEnv === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
    else (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    if (prevBypass === undefined) delete process.env.TURNSTILE_BYPASS_DEV;
    else process.env.TURNSTILE_BYPASS_DEV = prevBypass;
  }
});

import crypto from 'node:crypto';
import { checkAdminPassword, hashAdminPassword, verifyScryptHash } from '../lib/adminPassword';
import { pickClientIpFromHeaders, isFailClosedEnabled } from '../lib/rate-limit';
import { decryptReferralCode, encryptReferralCode } from '../lib/referral';

test('SEC-2026-016: scrypt hash verifica solo la contraseña correcta y rechaza formatos inválidos', () => {
  const stored = hashAdminPassword('una-frase-larga-de-prueba-123456');
  assert.equal(verifyScryptHash('una-frase-larga-de-prueba-123456', stored), true);
  assert.equal(verifyScryptHash('otra', stored), false);
  assert.equal(verifyScryptHash('x', 'scrypt:1:1:1:zz:zz'), false);
  assert.equal(verifyScryptHash('x', 'plaintext'), false);
  const prevH = process.env.ADMIN_PASSWORD_HASH;
  const prevP = process.env.ADMIN_PASSWORD;
  try {
    process.env.ADMIN_PASSWORD_HASH = stored;
    process.env.ADMIN_PASSWORD = 'legacy';
    const ok = checkAdminPassword('una-frase-larga-de-prueba-123456');
    assert.deepEqual(ok, { configured: true, valid: true, legacyPlaintext: false });
    const bad = checkAdminPassword('legacy');
    assert.equal(bad.configured && bad.valid, false);
    delete process.env.ADMIN_PASSWORD_HASH;
    const legacy = checkAdminPassword('legacy');
    assert.equal(legacy.configured && legacy.valid && legacy.legacyPlaintext, true);
    delete process.env.ADMIN_PASSWORD;
    assert.equal(checkAdminPassword('x').configured, false);
  } finally {
    if (prevH === undefined) delete process.env.ADMIN_PASSWORD_HASH; else process.env.ADMIN_PASSWORD_HASH = prevH;
    if (prevP === undefined) delete process.env.ADMIN_PASSWORD; else process.env.ADMIN_PASSWORD = prevP;
  }
});

test('SEC-2026-018: la IP verificada por Nginx tiene prioridad sobre cabeceras falsificables', () => {
  const h: Record<string, string> = {
    'x-verified-client-ip': '203.0.113.7',
    'cf-connecting-ip': '198.51.100.9',
    'x-forwarded-for': '1.1.1.1, 2.2.2.2',
  };
  assert.equal(pickClientIpFromHeaders((n) => h[n] ?? null), '203.0.113.7');
  delete h['x-verified-client-ip'];
  assert.equal(pickClientIpFromHeaders((n) => h[n] ?? null), '198.51.100.9');
  assert.equal(pickClientIpFromHeaders(() => null), '127.0.0.1');
});

test('SEC-2026-018: rate limit falla cerrado por defecto en producción', () => {
  const env = process.env as Record<string, string | undefined>;
  const prevEnv = env.NODE_ENV;
  const prevFlag = env.RATE_LIMIT_FAIL_CLOSED;
  try {
    env.NODE_ENV = 'production';
    delete env.RATE_LIMIT_FAIL_CLOSED;
    assert.equal(isFailClosedEnabled(), true);
    env.RATE_LIMIT_FAIL_CLOSED = 'false';
    assert.equal(isFailClosedEnabled(), false);
    env.NODE_ENV = 'development';
    delete env.RATE_LIMIT_FAIL_CLOSED;
    assert.equal(isFailClosedEnabled(), false);
  } finally {
    if (prevEnv === undefined) delete env.NODE_ENV; else env.NODE_ENV = prevEnv;
    if (prevFlag === undefined) delete env.RATE_LIMIT_FAIL_CLOSED; else env.RATE_LIMIT_FAIL_CLOSED = prevFlag;
  }
  void crypto;
});

test('SEC-2026-019: referral usa MAGIC_LINK_SECRET dedicado y descifra enlaces legacy de CRON_SECRET', () => {
  const prevMagic = process.env.MAGIC_LINK_SECRET;
  const prevCron = process.env.CRON_SECRET;
  const prevEnv = (process.env as Record<string, string | undefined>).NODE_ENV;
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    process.env.CRON_SECRET = 'legacy-cron-secret-value-at-least-32-chars';
    delete process.env.MAGIC_LINK_SECRET;
    assert.equal(encryptReferralCode('legacy@example.com'), '');

    // Simular enlace previo generado con CRON_SECRET antes de separar secretos
    process.env.MAGIC_LINK_SECRET = process.env.CRON_SECRET;
    const legacyToken = encryptReferralCode('legacy@example.com');
    assert.ok(legacyToken.startsWith('ref_'));

    // Tras rotar a MAGIC_LINK_SECRET dedicado, ambos se descifran
    process.env.MAGIC_LINK_SECRET = 'dedicated-magic-link-secret-32-chars-minimum';
    const newToken = encryptReferralCode('nuevo@example.com');
    assert.equal(decryptReferralCode(newToken), 'nuevo@example.com');
    assert.equal(decryptReferralCode(legacyToken), 'legacy@example.com');
  } finally {
    if (prevMagic === undefined) delete process.env.MAGIC_LINK_SECRET; else process.env.MAGIC_LINK_SECRET = prevMagic;
    if (prevCron === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = prevCron;
    if (prevEnv === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV; else (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
  }
});
