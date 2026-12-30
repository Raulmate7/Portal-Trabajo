import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CONVERSION_EVENT_MAP } from '../lib/analytics';
import { extractUtmFromSearchParams, sanitizeUtmValue, UTM_KEYS } from '../lib/utmAttribution';

const CWD = process.cwd();
const ROOT = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Phase 5: UTM extraction sanitizes all 5 standard UTM keys', () => {
  const sp = new URLSearchParams(
    'utm_source=Meta Ads!&utm_medium=cpc&utm_campaign=Alertas_Dic2026&utm_content=var-a&utm_term=remoto+es'
  );
  const utms = extractUtmFromSearchParams(sp);
  assert.deepEqual(Object.keys(utms), [...UTM_KEYS]);
  assert.equal(utms.utm_source, 'metaads');
  assert.equal(utms.utm_medium, 'cpc');
  assert.equal(utms.utm_campaign, 'alertas_dic2026');
  assert.equal(utms.utm_content, 'var-a');
  assert.equal(sanitizeUtmValue('  LinkedIn<script>  '), 'linkedinscript');
});

test('Phase 5: CONVERSION_EVENT_MAP covers all required revenue & retention events', () => {
  const required = [
    'outbound_apply_click',
    'newsletter_signup_started',
    'newsletter_signup_confirmed',
    'telegram_cta_click',
    'job_alert_created',
    'calculator_used',
    'rdl_filter_toggled',
    'sponsor_page_view',
    'post_job_cta_click',
    'post_job_submitted',
  ] as const;
  for (const name of required) {
    assert.ok(name in CONVERSION_EVENT_MAP, `Missing conversion event: ${name}`);
  }
});

test('Phase 5: SiteMetricsTracker uses first-touch UTM attribution helpers', () => {
  const tracker = fs.readFileSync(path.join(ROOT, 'components/SiteMetricsTracker.tsx'), 'utf8');
  assert.ok(tracker.includes('saveFirstTouchUtm'));
  assert.ok(tracker.includes('readFirstTouchUtm'));
  assert.ok(tracker.includes('extractUtmFromSearchParams'));
});
