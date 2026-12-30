import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const CWD = process.cwd();
const ROOT = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Phase 8: /alertas landing uses DOI, first-touch UTMs and no display ads', () => {
  const page = fs.readFileSync(path.join(ROOT, 'app/(es)/alertas/page.tsx'), 'utf8');
  assert.ok(!page.includes('AdBanner'));
  assert.ok(page.includes('LIMIT 3'));
  assert.ok(page.includes('Double Opt-In'));

  const form = fs.readFileSync(path.join(ROOT, 'components/AlertsLandingForm.tsx'), 'utf8');
  assert.ok(form.includes('readFirstTouchUtm'));
  assert.ok(form.includes('newsletter_signup_started'));
  assert.ok(form.includes('consent_text_snapshot'));
  assert.ok(form.includes('/api/subscribe'));
  assert.ok(form.includes('TurnstileWidget'));
  assert.ok(form.includes('turnstileToken'));

  const confirm = fs.readFileSync(path.join(ROOT, 'app/api/subscribe/confirm/route.ts'), 'utf8');
  assert.ok(confirm.includes("'v2026.12'"));
});

test('Phase 8: CookieBanner enforces strict AEPD button parity and policyVersion v2026.12', () => {
  const banner = fs.readFileSync(path.join(ROOT, 'components/CookieBanner.tsx'), 'utf8');
  assert.ok(banner.includes("const COOKIE_POLICY_VERSION = 'v2026.12';"));
  assert.ok(banner.includes('policyVersion: COOKIE_POLICY_VERSION'));
  // Ensure neither Accept nor Reject uses asymmetric btn-primary styling
  assert.ok(!banner.includes('btn-primary !text-[14px]'));
});
