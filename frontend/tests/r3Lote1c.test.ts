import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

const FE_DIR = process.cwd();

test('R3-M01-001 & R3-M01-002: redirect filtra moderación/open-redirect y ApplyButton evita window.open post-await', () => {
  const redirSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/redirect/[id]/page.tsx'), 'utf8');
  assert.match(redirSrc, /moderation_status/);
  assert.match(redirSrc, /BLOCKED_MODERATION_STATUSES/);
  assert.match(redirSrc, /SAFE_REL_PATH/);
  assert.match(redirSrc, /redirect:click:/);

  const applySrc = fs.readFileSync(path.join(FE_DIR, 'components/ApplyButton.tsx'), 'utf8');
  assert.doesNotMatch(applySrc, /const opened = window\.open/);
  assert.match(applySrc, /successCtaRef/);
  assert.match(applySrc, /href=\{fastTargetHref\}/);
});

test('R3-M02-001 & R3-M02-002: sin bucles BroadcastChannel ni saved_jobs_changed', () => {
  const saveBtnSrc = fs.readFileSync(path.join(FE_DIR, 'components/SaveJobButton.tsx'), 'utf8');
  assert.doesNotMatch(saveBtnSrc, /const handleAuthChange = \(\) => \{\s*resetSharedAuthState\(\);/);

  const clientAuthSrc = fs.readFileSync(path.join(FE_DIR, 'lib/clientAuthState.ts'), 'utf8');
  assert.match(clientAuthSrc, /dispatchLocal\?: boolean/);

  const perfilSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/mi-perfil/page.tsx'), 'utf8');
  assert.doesNotMatch(perfilSrc, /resetSharedAuthState\(\);\s*\n\s*window\.dispatchEvent\(new Event\('auth_state_changed'\)\);/);

  const storageSrc = fs.readFileSync(path.join(FE_DIR, 'lib/savedJobsStorage.ts'), 'utf8');
  assert.match(storageSrc, /options\?: \{ silent\?: boolean \}/);

  const savedPageSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/ofertas-guardadas/page.tsx'), 'utf8');
  assert.match(savedPageSrc, /\{ silent: true \}/);
});

test('R3-M02-003 & R3-M02-004: filtros RGPD en emailSync y streak_reminder_enabled real', () => {
  const meSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/auth/me/route.ts'), 'utf8');
  assert.match(meSrc, /techKeywordsPayloadSchema/);
  assert.match(meSrc, /emailNotificationsChanged/);

  const syncSrc = fs.readFileSync(path.join(FE_DIR, 'lib/emailSync.ts'), 'utf8');
  assert.match(syncSrc, /params\.emailNotificationsChanged === false && hasFilterUpdates/);
  assert.match(syncSrc, /min_salary_pref/);
  assert.match(syncSrc, /isExplicitMarketingOptIn/);
  assert.match(syncSrc, /console\.error\('\[emailSync\]/);

  const subSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/subscribe/route.ts'), 'utf8');
  assert.match(subSrc, /streak_reminder_enabled = TRUE/);
  assert.doesNotMatch(subSrc, /INSERT IGNORE INTO streak_reminders/);

  const streakSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/streak/route.ts'), 'utf8');
  assert.match(streakSrc, /streak_reminder_enabled = FALSE/);

  const unsubSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/unsubscribe/route.ts'), 'utf8');
  assert.match(unsubSrc, /streak_reminder_enabled = FALSE/);

  const uiStreakSrc = fs.readFileSync(path.join(FE_DIR, 'components/UserStreak.tsx'), 'utf8');
  assert.match(uiStreakSrc, /\/api\/streak\?reminder=1/);
});

test('R3-M04-001..004: AccessibleModal portal, sw.js contraste/precache y token --border-control', () => {
  const modalSrc = fs.readFileSync(path.join(FE_DIR, 'components/AccessibleModal.tsx'), 'utf8');
  assert.match(modalSrc, /createPortal\(/);
  assert.match(modalSrc, /document\.body/);
  assert.match(modalSrc, /el\.contains\(container\)/);

  const swSrc = fs.readFileSync(path.join(FE_DIR, 'public/sw.js'), 'utf8');
  assert.match(swSrc, /portal-precache-v5/);
  assert.match(swSrc, /--accent-ink:#0a0d14/);
  assert.match(swSrc, /Sin conexión a internet/);
  assert.match(swSrc, /AbortController/);
  assert.match(swSrc, /502.*503.*504/);
  assert.match(swSrc, /event\.waitUntil\(enforceCacheLimit/);

  const cssSrc = fs.readFileSync(path.join(FE_DIR, 'app/globals.css'), 'utf8');
  assert.match(cssSrc, /--border-control: rgba\(11, 12, 14, 0\.45\)/);
  assert.match(cssSrc, /--border-control: rgba\(233, 237, 243, 0\.42\)/);
  assert.match(cssSrc, /--p-inv-border-control:/);
});
