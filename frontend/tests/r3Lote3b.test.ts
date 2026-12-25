import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeTechKeywordsPayload } from '../lib/techOptions';
import { generateOpaqueReferralCode } from '../lib/referral';
import { createDoubleOptInToken, verifyDoubleOptInToken } from '../lib/doiToken';

function read(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

export async function runTests() {
  // 1. normalizeTechKeywordsPayload (R3-M02-013)
  const fromLegacy = normalizeTechKeywordsPayload(
    JSON.stringify({ techs: ['React', 'Node.js', 'React'], operator: 'AND', customKeywords: ['Terraform!', 'Next.js'] })
  );
  assert.deepEqual(fromLegacy, {
    keywords: ['React', 'Node.js'],
    operator: 'AND',
    customKeywords: ['terraform', 'next.js'],
  });
  const fromModern = normalizeTechKeywordsPayload({ keywords: ['python', 'go'], operator: 'OR' });
  assert.deepEqual(fromModern, { keywords: ['python', 'go'], operator: 'OR' });
  assert.equal(normalizeTechKeywordsPayload('not-json'), null);
  assert.equal(normalizeTechKeywordsPayload([]), null);

  // 2. Opaque referral code (R3-M02-016)
  const code1 = generateOpaqueReferralCode();
  const code2 = generateOpaqueReferralCode();
  assert.match(code1, /^[a-f0-9]{10}$/);
  assert.notEqual(code1, code2);
  assert.equal(code1.includes('@'), false);

  // 3. DOI token secret decoupling & previous rotation (R3-M02-029)
  const prevNodeEnv = process.env.NODE_ENV;
  const prevUnsub = process.env.UNSUBSCRIBE_SECRET;
  const prevUnsubPrev = process.env.UNSUBSCRIBE_SECRET_PREVIOUS;
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    process.env.UNSUBSCRIBE_SECRET = 'new_secret_value_0123456789abcdef';
    process.env.UNSUBSCRIBE_SECRET_PREVIOUS = 'old_secret_value_0123456789abcdef';
    const oldToken = createDoubleOptInToken('test@example.com', Date.now(), 'old_secret_value_0123456789abcdef');
    const verifiedWithPrev = verifyDoubleOptInToken('test@example.com', oldToken);
    assert.equal(verifiedWithPrev.valid, true);
    const badToken = createDoubleOptInToken('test@example.com', Date.now(), 'completely_different_secret_99999');
    assert.equal(verifyDoubleOptInToken('test@example.com', badToken).valid, false);
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    if (prevUnsub === undefined) delete process.env.UNSUBSCRIBE_SECRET;
    else process.env.UNSUBSCRIBE_SECRET = prevUnsub;
    if (prevUnsubPrev === undefined) delete process.env.UNSUBSCRIBE_SECRET_PREVIOUS;
    else process.env.UNSUBSCRIBE_SECRET_PREVIOUS = prevUnsubPrev;
  }

  // 4. R3-M02-005: Cross-tab cache invalidation & cookie cleanup
  const clientAuthSrc = read('lib/clientAuthState.ts');
  assert.match(clientAuthSrc, /invalidateSharedSavedJobs\(\);\s*resetSharedReactionsCache\(\);/);
  const logoutSrc = read('app/api/auth/logout/route.ts');
  assert.match(logoutSrc, /portal_streak_sig/);
  const loginSrc = read('app/api/auth/login/route.ts');
  assert.match(loginSrc, /MAGIC_SESSION_COOKIE/);

  // 5. R3-M02-006 & R3-M02-008: Single-use DOI & no auto-POST in /darse-de-baja
  const confirmSrc = read('app/api/subscribe/confirm/route.ts');
  assert.match(confirmSrc, /status = 'pending_confirmation' AND confirmed_at IS NULL/);
  const unsubPageSrc = read('app/(es)/darse-de-baja/page.tsx');
  assert.equal(/autoTriggeredRef/.test(unsubPageSrc), false);
  assert.match(unsubPageSrc, /sessionStorage\.setItem\('unsub_confirmed_email'/);

  // 6. R3-M02-009: No 503 enumeration oracle in forgot-password / unsubscribe
  const forgotSrc = read('app/api/auth/forgot-password/route.ts');
  assert.equal(/status:\s*503/.test(forgotSrc), false);
  assert.match(forgotSrc, /ROLLBACK/);
  const unsubApiSrc = read('app/api/unsubscribe/route.ts');
  assert.match(unsubApiSrc, /unsubscribe_link_send_failed/);
  assert.match(unsubApiSrc, /downgrade_weekly_reactivation/);

  // 7. R3-M02-010: session-check returns 503 on db_error
  const sessCheckSrc = read('app/api/auth/session-check/route.ts');
  assert.match(sessCheckSrc, /getCurrentUserWithStatus/);
  assert.match(sessCheckSrc, /status:\s*503/);

  // 8. R3-M02-011: magicTokens removes Upstash & checks rowCount === 1
  const magicSrc = read('lib/magicTokens.ts');
  assert.equal(/UPSTASH_REDIS_REST_URL/.test(magicSrc), false);
  assert.match(magicSrc, /rowCount \?\? 0\) === 1/);
  const magicSessSrc = read('app/api/auth/magic-session/route.ts');
  assert.match(magicSessSrc, /min_salary_pref, is_premium/);
  assert.match(magicSessSrc, /revokeSecureToken\(token\)/);

  // 9. R3-M02-012 / 014 / 015 / 016 / 017 / 018 / 027 / 030 contracts
  const registerSrc = read('app/api/auth/register/route.ts');
  assert.match(registerSrc, /pending_prefs_json/);
  assert.match(registerSrc, /NULL, TRUE, \$7/);
  const resetPwdSrc = read('app/api/auth/reset-password/route.ts');
  assert.match(resetPwdSrc, /pending_verification/);
  const upgradeSrc = read('app/api/auth/upgrade-magic/route.ts');
  assert.match(upgradeSrc, /upgrade_magic_account/);
  assert.match(upgradeSrc, /privacy_policy_version/);
  const meSrc = read('app/api/auth/me/route.ts');
  assert.match(meSrc, /response\.cookies\.set\(MAGIC_SESSION_COOKIE, '', clearSessionOpts\)/);
  const exportSrc = read('app/api/auth/export/route.ts');
  assert.match(exportSrc, /exportGdprSubjectData/);
  const sidebarSrc = read('app/(es)/mi-perfil/components/ProfileSidebar.tsx');
  assert.match(sidebarSrc, /!isPremium && \(/);
  const savedJobsApiSrc = read('app/api/auth/saved-jobs/route.ts');
  assert.match(savedJobsApiSrc, /remainingSlots/);
  assert.match(savedJobsApiSrc, /purgeExpired/);
  assert.match(savedJobsApiSrc, /status:\s*404/);
  const reactionsApiSrc = read('app/api/auth/reactions/route.ts');
  assert.match(reactionsApiSrc, /export async function DELETE/);
  const clientReactionsSrc = read('lib/clientReactions.ts');
  assert.equal(/as unknown as ReactionVote/.test(clientReactionsSrc), false);
  const userAuthSrc = read('lib/userAuth.ts');
  assert.match(userAuthSrc, /last_active_at/);
  assert.match(userAuthSrc, /activeRows\.length >= 15/);
  const billingSrc = read('app/api/auth/billing-portal/route.ts');
  assert.match(billingSrc, /status:\s*502/);
  assert.match(billingSrc, /cacheDeleteKey/);

  // 10. UI Polish contracts (R3-M02-007, 019, 020, 021, 022, 023, 024, 025, 028)
  const toastSrc = read('components/SaveJobToastHost.tsx');
  assert.match(toastSrc, /visibleRef/);
  assert.match(toastSrc, /\}, \[\]\);/);
  const streakSrc = read('components/UserStreak.tsx');
  assert.match(streakSrc, /auth_state_changed/);
  const refShareSrc = read('components/ReferralShareActions.tsx');
  assert.match(refShareSrc, /useState\(false\)/);
  const recViewedSrc = read('components/RecentlyViewed.tsx');
  assert.equal(/className="block min-h-\[44px\] flex/.test(recViewedSrc), false);
  const referidosSrc = read('app/(es)/referidos/page.tsx');
  assert.match(referidosSrc, /role="tablist"/);
  const regClientSrc = read('app/(es)/registro/RegisterClient.tsx');
  assert.match(regClientSrc, /aria-pressed=\{role === opt\.id\}/);

  console.log('✅ r3Lote3b.test.ts passed');
}
