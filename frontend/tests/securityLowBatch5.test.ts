import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { calculateSpanishNetSalary } from '../lib/spanishTax';
import { resolveWidgetTech, resolveWidgetCity, WIDGET_TECHS, WIDGET_CITIES } from '../lib/widgetCatalog';

import {
  getSensitiveCookieName,
  readCookieWithLegacyFallback,
} from '../lib/cookieNames';
import {
  closeLocalRedisPoolForTests,
  getClientIp,
  RateLimiter,
} from '../lib/rate-limit';
import {
  eraseGdprSubjectData,
  exportGdprSubjectData,
} from '../lib/gdprSubject';
import {
  SAFE_MARKDOWN_URI_RE,
  sanitizeMarkdownLinkUrl,
} from '../lib/urlSafety';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');
const REPO_DIR = fs.existsSync(path.join(CWD, '.github')) ? CWD : path.resolve(FE_DIR, '..');

function withEnv(vars: Record<string, string | undefined>, fn: () => void | Promise<void>) {
  const prev: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) {
    prev[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  const restore = () => {
    for (const k of Object.keys(vars)) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  };
  try {
    const out = fn();
    if (out && typeof (out as Promise<void>).then === 'function') {
      return (out as Promise<void>).finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test('SEC-2026-027: getSensitiveCookieName antepone __Host- solo en producción y readCookieWithLegacyFallback mantiene compatibilidad', async () => {
  await withEnv({ NODE_ENV: 'development' }, () => {
    assert.equal(getSensitiveCookieName('admin_session'), 'admin_session');
    assert.equal(getSensitiveCookieName('user_session'), 'user_session');
    const jar: Record<string, string> = { admin_session: 'dev-tok' };
    assert.equal(readCookieWithLegacyFallback((n) => jar[n], 'admin_session'), 'dev-tok');
  });

  await withEnv({ NODE_ENV: 'production' }, () => {
    assert.equal(getSensitiveCookieName('admin_session'), '__Host-admin_session');
    assert.equal(getSensitiveCookieName('admin_trusted_device'), '__Host-admin_trusted_device');
    assert.equal(getSensitiveCookieName('user_session'), '__Host-user_session');
    assert.equal(getSensitiveCookieName('recruiter_session'), '__Host-recruiter_session');

    const both: Record<string, string> = {
      '__Host-admin_session': 'new-host-tok',
      admin_session: 'old-legacy-tok',
    };
    assert.equal(readCookieWithLegacyFallback((n) => both[n], 'admin_session'), 'new-host-tok');

    const legacyOnly: Record<string, string> = {
      admin_session: 'old-legacy-tok',
    };
    assert.equal(readCookieWithLegacyFallback((n) => legacyOnly[n], 'admin_session'), undefined);
  });

  await withEnv({ NODE_ENV: 'production', ALLOW_LEGACY_COOKIE_NAMES: 'true' }, () => {
    const legacyOnly: Record<string, string> = {
      admin_session: 'old-legacy-tok',
    };
    assert.equal(readCookieWithLegacyFallback((n) => legacyOnly[n], 'admin_session'), 'old-legacy-tok');
  });

  const adminAuthSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/admin/auth/route.ts'), 'utf8');
  const middlewareSrc = fs.readFileSync(path.join(FE_DIR, 'middleware.ts'), 'utf8');
  const userAuthSrc = fs.readFileSync(path.join(FE_DIR, 'lib/userAuth.ts'), 'utf8');
  const recruiterSrc = fs.readFileSync(path.join(FE_DIR, 'lib/recruiterSession.ts'), 'utf8');

  assert.match(adminAuthSrc, /getSensitiveCookieName\('admin_session'\)/);
  assert.match(middlewareSrc, /readCookieWithLegacyFallback/);
  assert.match(userAuthSrc, /getSensitiveCookieName\('user_session'\)/);
  assert.match(recruiterSrc, /getSensitiveCookieName\('recruiter_session'\)/);
});

test('SEC-2026-028: RateLimiter reutiliza socket TCP único y ejecuta MULTI/INCR/PEXPIRE NX/PTTL/EXEC atómico', async () => {
  let connections = 0;
  const commandsSeen: string[][] = [];
  let counter = 0;

  const parseCommandsFromBuffer = (chunk: string): string[][] => {
    const out: string[][] = [];
    const lines = chunk.split('\r\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.startsWith('*')) {
        i++;
        continue;
      }
      const argc = parseInt(line.slice(1), 10);
      if (isNaN(argc) || argc <= 0) {
        i++;
        continue;
      }
      const args: string[] = [];
      let pos = i + 1;
      for (let a = 0; a < argc && pos + 1 < lines.length; a++) {
        if (lines[pos].startsWith('$')) {
          args.push(lines[pos + 1]);
          pos += 2;
        } else {
          break;
        }
      }
      if (args.length === argc) {
        out.push(args);
        i = pos;
      } else {
        break;
      }
    }
    return out;
  };

  const activeSockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    activeSockets.add(socket);
    socket.on('close', () => activeSockets.delete(socket));
    connections++;
    let inMulti = false;
    socket.on('data', (data) => {
      const cmds = parseCommandsFromBuffer(data.toString('utf8'));
      for (const cmd of cmds) {
        commandsSeen.push(cmd);
        const op = cmd[0]?.toUpperCase();
        if (op === 'AUTH') {
          socket.write('+OK\r\n');
        } else if (op === 'MULTI') {
          inMulti = true;
          socket.write('+OK\r\n');
        } else if (op === 'EXEC') {
          inMulti = false;
          counter++;
          socket.write(`*3\r\n:${counter}\r\n:1\r\n:59000\r\n`);
        } else if (inMulti) {
          socket.write('+QUEUED\r\n');
        } else {
          socket.write('+OK\r\n');
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as net.AddressInfo;

  try {
    await withEnv({ REDIS_URL: `redis://:testpass@127.0.0.1:${addr.port}` }, async () => {
      const limiter = new RateLimiter(60_000, 3, 'test_batch5');
      const r1 = await limiter.limitKeyAsync('client-a');
      const r2 = await limiter.limitKeyAsync('client-a');

      assert.equal(r1.success, true);
      assert.equal(r1.remaining, 2);
      assert.equal(r2.success, true);
      assert.equal(r2.remaining, 1);
      assert.equal(connections, 1, 'Debe reutilizar la conexión TCP persistente sin abrir sockets por petición');

      const authCmds = commandsSeen.filter((c) => c[0] === 'AUTH');
      assert.equal(authCmds.length, 1, 'AUTH debe ejecutarse una única vez por conexión');
      assert.ok(commandsSeen.some((c) => c[0] === 'MULTI'));
      assert.ok(commandsSeen.some((c) => c[0] === 'PEXPIRE' && c[3] === 'NX'));
      assert.ok(commandsSeen.some((c) => c[0] === 'EXEC'));
    });
  } finally {
    closeLocalRedisPoolForTests();
    for (const sock of activeSockets) sock.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('SEC-2026-051: sanitizeMarkdownLinkUrl y SAFE_MARKDOWN_URI_RE bloquean URIs //evil.com y añaden nofollow ugc', () => {
  assert.equal(SAFE_MARKDOWN_URI_RE.test('//evil.com/phish'), false);
  assert.equal(SAFE_MARKDOWN_URI_RE.test('javascript:alert(1)'), false);
  assert.equal(SAFE_MARKDOWN_URI_RE.test('/trabajos/react'), true);
  assert.equal(SAFE_MARKDOWN_URI_RE.test('https://example.com'), true);

  assert.deepEqual(sanitizeMarkdownLinkUrl('//evil.com/steal'), { safeHref: '#', isExternal: false });
  assert.deepEqual(sanitizeMarkdownLinkUrl('/\\evil.com'), { safeHref: '#', isExternal: false });
  assert.deepEqual(sanitizeMarkdownLinkUrl('javascript:alert(1)'), { safeHref: '#', isExternal: false });
  assert.deepEqual(sanitizeMarkdownLinkUrl('data:text/html,<script>'), { safeHref: '#', isExternal: false });

  const ext = sanitizeMarkdownLinkUrl('https://empresa.example/job?id=1');
  assert.equal(ext.isExternal, true);
  assert.match(ext.safeHref, /^https:\/\/empresa\.example/);

  const internal = sanitizeMarkdownLinkUrl('/trabajos/python');
  assert.deepEqual(internal, { safeHref: '/trabajos/python', isExternal: false });

  const sanitizeSrc = fs.readFileSync(path.join(FE_DIR, 'lib/htmlSanitize.ts'), 'utf8');
  const mdSrc = fs.readFileSync(path.join(FE_DIR, 'lib/markdown.tsx'), 'utf8');
  assert.match(sanitizeSrc, /SAFE_MARKDOWN_URI_RE/);
  assert.match(mdSrc, /nofollow ugc noopener noreferrer/);
});

test('SEC-2026-012/013/014/041/042/043/052/053/062/072: contratos de hardening restantes', () => {
  const nginxConf = fs.readFileSync(path.join(REPO_DIR, 'deploy/nginx/proyecto_empleo.conf'), 'utf8');
  const scriptBajas = fs.readFileSync(path.join(REPO_DIR, 'scripts/hardening/apply_bajas_s4_server.sh'), 'utf8');
  const dbSrc = fs.readFileSync(path.join(FE_DIR, 'lib/db.ts'), 'utf8');
  const actionsSrc = fs.readFileSync(path.join(FE_DIR, 'app/actions.ts'), 'utf8');
  const savedJobsSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/auth/saved-jobs/route.ts'), 'utf8');
  const stripeSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/webhooks/stripe/route.ts'), 'utf8');
  const joobleSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/feeds/jooble/route.ts'), 'utf8');
  const talentSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/feeds/talent/route.ts'), 'utf8');
  const trackOpenSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/track-open/route.ts'), 'utf8');
  const revalidateSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/internal/revalidate/route.ts'), 'utf8');
  const middlewareSrc = fs.readFileSync(path.join(FE_DIR, 'middleware.ts'), 'utf8');
  const ciSrc = fs.readFileSync(path.join(REPO_DIR, '.github/workflows/ci.yml'), 'utf8');
  const deploySrc = fs.readFileSync(path.join(REPO_DIR, '.github/workflows/deploy_server.yml'), 'utf8');
  const dependabotExists = fs.existsSync(path.join(REPO_DIR, '.github/dependabot.yml'));

  // 012 & 013 & 014
  assert.ok((nginxConf.match(/server_tokens off;/g) || []).length >= 2);
  assert.match(nginxConf, /location \^~ \/api\/internal\//);
  assert.match(scriptBajas, /avahi-daemon/);
  assert.match(scriptBajas, /xrdp/);
  assert.match(scriptBajas, /MYSQL_SOCKET_PATH/);
  assert.match(dbSrc, /MYSQL_SOCKET_PATH/);
  assert.match(dbSrc, /LEGACY_CONFIG_ERROR/);

  // 041 & 052
  assert.match(actionsSrc, /safeRevalidatePath/);
  assert.doesNotMatch(actionsSrc, /return \{ success: false, error: error\.message \}/);
  assert.match(actionsSrc, /premiumLeadSchema/);
  assert.match(actionsSrc, /isValidLinkedInUrl/);
  assert.match(savedJobsSrc, /actionsRateLimiter/);
  assert.match(savedJobsSrc, /placeholders\.join\(', '\)/);

  // 042
  assert.match(stripeSrc, /escapeHtml\(customerEmail\)/);
  assert.match(stripeSrc, /maskEmail\(recruiterEmail\)/);
  assert.match(stripeSrc, /maskEmail\(payerEmail\)/);

  // 043
  assert.match(joobleSrc, /jobsApiLimiter/);
  assert.match(joobleSrc, /FEED_CACHE_TTL_MS/);
  assert.match(talentSrc, /jobsApiLimiter/);
  assert.match(talentSrc, /FEED_CACHE_TTL_MS/);
  assert.match(trackOpenSrc, /recentOpens/);

  // 053 & 072 & R3-M09-007
  const internalLoopbackSrc = fs.readFileSync(path.join(FE_DIR, 'lib/internalLoopback.ts'), 'utf8');
  assert.match(revalidateSrc, /isStrictLoopbackRequest/);
  assert.match(internalLoopbackSrc, /LOOPBACK_IPS/);
  assert.match(internalLoopbackSrc, /x-verified-client-ip/);
  assert.match(middlewareSrc, /private, no-store, max-age=0/);
  assert.match(middlewareSrc, /no-cache/);

  // 062
  assert.equal(dependabotExists, true);
  assert.doesNotMatch(ciSrc, /uses:\s*actions\/[a-z-]+@v\d+/);
  assert.match(ciSrc, /uses:\s*actions\/checkout@[0-9a-f]{40}/);
  assert.match(ciSrc, /pip-audit/);
  assert.doesNotMatch(deploySrc, /StrictHostKeyChecking=accept-new/);
  assert.match(deploySrc, /StrictHostKeyChecking=yes/);
  assert.match(deploySrc, /SSH_KNOWN_HOSTS/);
  assert.match(deploySrc, /uses:\s*tailscale\/github-action@[0-9a-f]{40}/);
  assert.match(deploySrc, /chmod g\+rwX/);
  assert.match(deploySrc, /chmod g\+s/);
  assert.match(deploySrc, /route-cache/);
  assert.match(deploySrc, /fetch-cache/);
});

test('SQL ESCAPE clauses use double backslash and deploy grants route-cache write permissions', () => {
  const sqlFiles = [
    'lib/salarios.ts',
    'lib/jobFiltersSql.ts',
    'app/feed.xml/route.ts',
    'app/(es)/trabajos/informatica-tecnologia/page.tsx',
  ];
  for (const rel of sqlFiles) {
    const src = fs.readFileSync(path.join(FE_DIR, rel), 'utf8');
    // Prohibido ESCAPE '\\' (1 backslash en string runtime) que rompe translatePostgresToMysql y MySQL
    assert.doesNotMatch(src, /ESCAPE '\\\\'/);
    assert.match(src, /ESCAPE '\\\\\\\\'/);
  }
});

test('Nginx fallback security headers and middleware /admin HSTS contract', () => {
  const nginxConf = fs.readFileSync(path.join(REPO_DIR, 'deploy/nginx/proyecto_empleo.conf'), 'utf8');
  const middlewareSrc = fs.readFileSync(path.join(FE_DIR, 'middleware.ts'), 'utf8');

  for (const mapVar of [
    '$sec_fallback_hsts',
    '$sec_fallback_csp',
    '$sec_fallback_xcto',
    '$sec_fallback_perm',
    '$sec_fallback_referrer',
    '$sec_fallback_xfo',
  ]) {
    assert.ok(nginxConf.includes(mapVar), `Falta fallback ${mapVar} en deploy/nginx/proyecto_empleo.conf`);
  }
  assert.match(nginxConf, /add_header Strict-Transport-Security \$sec_fallback_hsts always;/);
  assert.match(nginxConf, /add_header Content-Security-Policy \$sec_fallback_csp always;/);
  assert.match(nginxConf, /add_header X-Content-Type-Options \$sec_fallback_xcto always;/);
  assert.match(nginxConf, /add_header Permissions-Policy \$sec_fallback_perm always;/);

  // /admin debe reutilizar applySecurityHeaders (incluye Strict-Transport-Security en producción)
  assert.match(middlewareSrc, /function applySecurityHeaders\(/);
  assert.match(middlewareSrc, /applyAdminHeaders/);
});

test('M09-021: getClientIp prioriza x-verified-client-ip e ignora req.ip loopback', () => {
  const reqWithLoopbackIp = {
    ip: '127.0.0.1',
    headers: new Headers({
      'x-verified-client-ip': '203.0.113.45',
      'cf-connecting-ip': '198.51.100.12',
    }),
  } as unknown as Request;
  assert.equal(getClientIp(reqWithLoopbackIp), '203.0.113.45');

  const reqWithLoopbackV6AndCf = {
    ip: '::1',
    headers: new Headers({
      'cf-connecting-ip': '198.51.100.12',
    }),
  } as unknown as Request;
  assert.equal(getClientIp(reqWithLoopbackV6AndCf), '198.51.100.12');
});

test('M09-030: gdprSubject exporta consent_audit_log/job_reactions/NIF y eraseGdprSubjectData reporta errores SQL', async () => {
  const executed: Array<{ sql: string; params?: any[] }> = [];
  const fakeClient = {
    query: async (sql: string, params?: any[]) => {
      executed.push({ sql, params });
      if (sql.includes('FROM users WHERE email')) return { rows: [{ id: 42, email: 'test@example.com' }] };
      if (sql.includes('FROM consent_audit_log')) return { rows: [{ id: 1, action: 'subscribe' }] };
      if (sql.includes('FROM job_reactions')) return { rows: [{ id: 2, job_id: 'j1', reaction_type: 'like' }] };
      if (sql.includes('FROM sponsored_jobs')) return { rows: [{ id: 3, company_nif: 'B12345678' }] };
      if (sql.includes('FROM display_sponsors')) return { rows: [{ id: 4, company_nif: 'B87654321' }] };
      if (sql.includes('FROM recruiter_credits')) return { rows: [{ id: 5, credits_remaining: 2 }] };
      return { rows: [] };
    },
  };

  const exported = await exportGdprSubjectData(fakeClient, 'Test@Example.com');
  assert.equal(exported.consentAuditLog.length, 1);
  assert.equal(exported.jobReactions.length, 1);
  assert.equal(exported.sponsoredJobs[0].company_nif, 'B12345678');
  assert.equal(exported.displaySponsors[0].company_nif, 'B87654321');
  assert.equal(exported.recruiterCredits[0].credits_remaining, 2);
  assert.equal(exported.partialWarnings.length, 0);

  const okRes = await eraseGdprSubjectData(fakeClient, 'Test@Example.com');
  assert.equal(okRes.ok, true);
  assert.equal(okRes.errors.length, 0);
  assert.ok(okRes.tablesProcessed.includes('job_reactions'));
  assert.ok(okRes.tablesProcessed.includes('display_sponsors'));
  assert.ok(okRes.tablesProcessed.includes('recruiter_credits'));
  assert.ok(executed.some((q) => q.sql.includes('UPDATE job_reactions SET user_id = NULL')));
  assert.ok(executed.some((q) => q.sql.includes('UPDATE display_sponsors')));
  assert.ok(executed.some((q) => q.sql.includes('UPDATE recruiter_credits')));

  const failingClient = {
    query: async (sql: string) => {
      if (sql.includes('DELETE FROM email_tracking')) {
        throw new Error('Deadlock found when trying to get lock');
      }
      return { rows: [] };
    },
  };
  const failRes = await eraseGdprSubjectData(failingClient, 'Test@Example.com');
  assert.equal(failRes.ok, false);
  assert.ok(failRes.errors.some((e) => e.includes('email_tracking')));
});

test('M09-020, M09-031, M10-001, M10-002, M10-015: contratos de hardening en admin, health y tracking', () => {
  const middlewareSrc = fs.readFileSync(path.join(FE_DIR, 'middleware.ts'), 'utf8');
  const sessionCheckSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/admin/session-check/route.ts'), 'utf8');
  const adminAuthSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/admin/auth/route.ts'), 'utf8');
  const healthDeepSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/health/deep/route.ts'), 'utf8');
  const trackOpenSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/track-open/route.ts'), 'utf8');
  const trackClickSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/track-click/route.ts'), 'utf8');
  const nginxConf = fs.readFileSync(path.join(REPO_DIR, 'deploy/nginx/proyecto_empleo.conf'), 'utf8');

  assert.match(middlewareSrc, /x-internal-session-check/);
  assert.match(middlewareSrc, /session_check_timeout/);
  assert.match(sessionCheckSrc, /verifyInternalSessionCheckTokenNode/);
  assert.match(sessionCheckSrc, /isStrictLoopbackRequest/);
  assert.match(sessionCheckSrc, /x-internal-session-check/);
  assert.doesNotMatch(nginxConf, /server_name[^\n]*\blocalhost\b/);

  assert.match(adminAuthSrc, /admin_auth_delete:/);
  assert.match(adminAuthSrc, /verifyAdminSessionTokenAsync/);
  assert.match(adminAuthSrc, /admin_revoke_unauthorized/);

  assert.match(healthDeepSrc, /\(!isProd \|\| legalConfigOk\)/);
  assert.match(healthDeepSrc, /degraded_reasons/);

  const trackingAuthSrc = fs.readFileSync(path.join(FE_DIR, 'lib/trackingAuth.ts'), 'utf8');
  assert.match(trackOpenSrc, /DISABLE_INDIVIDUAL_EMAIL_TRACKING/);
  assert.match(trackOpenSrc, /isDuplicateTrackingEvent/);
  assert.match(trackClickSrc, /DISABLE_INDIVIDUAL_EMAIL_TRACKING/);
  assert.match(trackClickSrc, /isDuplicateTrackingEvent/);
  assert.match(trackingAuthSrc, /createHash\('sha256'\)/);
});

test('Lote 1C (M03-001..003/013, M02-001/002/004, M01-039): contratos Stripe B2B, DOI sync, referidos y ApplyButton', () => {
  const verifySrc = fs.readFileSync(path.join(FE_DIR, 'app/api/checkout/verify/route.ts'), 'utf8');
  const newsletterCheckoutSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/checkout/newsletter/route.ts'), 'utf8');
  const newsletterVerifySrc = fs.readFileSync(path.join(FE_DIR, 'app/api/checkout/newsletter/verify/route.ts'), 'utf8');
  const webhookSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/webhooks/stripe/route.ts'), 'utf8');
  const renewSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/checkout/renew/route.ts'), 'utf8');
  const resendSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/auth/resend-verification/route.ts'), 'utf8');
  const confirmSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/subscribe/confirm/route.ts'), 'utf8');
  const subscribeApiSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/subscribe/route.ts'), 'utf8');
  const applyBtnSrc = fs.readFileSync(path.join(FE_DIR, 'components/ApplyButton.tsx'), 'utf8');

  assert.match(verifySrc, /session\.metadata\?\.jobId \|\| session\.metadata\?\.job_id/);
  assert.match(verifySrc, /jobSlug/);
  assert.match(newsletterCheckoutSrc, /session_id=\{CHECKOUT_SESSION_ID\}/);
  assert.match(newsletterVerifySrc, /newsletter_sponsor/);
  assert.match(webhookSrc, /GREATEST\(COALESCE\(featured_expires_at, NOW\(\)\), NOW\(\)\)/);
  assert.match(renewSrc, /getRecruiterSessionEmail/);
  assert.match(renewSrc, /renewal:\s*'true'/);

  assert.match(resendSrc, /NEUTRAL_PUBLIC_MSG/);
  assert.match(resendSrc, /verifyTurnstileToken/);
  assert.match(confirmSrc, /UPDATE users SET email_verified = TRUE, email_notifications_enabled = TRUE/);
  assert.match(subscribeApiSrc, /resolveReferrerEmailFromCookie/);
  assert.match(applyBtnSrc, /portal_subscribed/);
  assert.equal(applyBtnSrc.includes('window.location.href = targetHref'), false);
});

test('Lote 1D (M01-003..005/016/017/038, M04-001/002/004/005/006): moderación, caché Home y UX/A11y/SW', () => {
  const jobsLibSrc = fs.readFileSync(path.join(FE_DIR, 'lib/jobs.ts'), 'utf8');
  const homeSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/page.tsx'), 'utf8');
  const trackerSrc = fs.readFileSync(path.join(FE_DIR, 'components/SiteMetricsTracker.tsx'), 'utf8');
  const jobPageSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/job/[id]/page.tsx'), 'utf8');
  const ofertasHoySrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/ofertas-hoy/page.tsx'), 'utf8');
  const mejoresSemSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/mejores-ofertas-semana/page.tsx'), 'utf8');
  const empleoDiaSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/empleo-del-dia/page.tsx'), 'utf8');
  const ogJobSrc = fs.readFileSync(path.join(FE_DIR, 'app/job/[id]/opengraph-image.tsx'), 'utf8');
  const globalsSrc = fs.readFileSync(path.join(FE_DIR, 'app/globals.css'), 'utf8');
  const layoutSrc = fs.readFileSync(path.join(FE_DIR, 'components/BaseDocumentShell.tsx'), 'utf8');
  const headerSrc = fs.readFileSync(path.join(FE_DIR, 'components/Header.tsx'), 'utf8');
  const footerSrc = fs.readFileSync(path.join(FE_DIR, 'components/Footer.tsx'), 'utf8');
  const inAppSrc = fs.readFileSync(path.join(FE_DIR, 'components/InAppNotification.tsx'), 'utf8');
  const pillSrc = fs.readFileSync(path.join(FE_DIR, 'components/CompareFloatingPill.tsx'), 'utf8');

  assert.match(jobsLibSrc, /!filters\.withSalary/);
  assert.match(jobsLibSrc, /cache\(/);
  assert.match(jobsLibSrc, /getCachedJobOfTheDay/);
  assert.match(homeSrc, /data-search-query=/);
  assert.match(trackerSrc, /MutationObserver/);

  for (const src of [jobPageSrc, ofertasHoySrc, mejoresSemSrc, empleoDiaSrc, ogJobSrc]) {
    assert.ok(
      src.includes('ACTIVE_MODERATED_JOB_SQL') || src.includes("manual_rejected"),
      'Falta filtro de moderación en ruta pública de ofertas'
    );
  }

  assert.match(globalsSrc, /--accent-ink:\s*var\(--p-accent-ink\)/);
  assert.match(globalsSrc, /\[data-band="inverse"\]/);
  assert.match(footerSrc, /data-band="inverse"/);
  assert.match(inAppSrc, /data-band="inverse"/);
  assert.match(inAppSrc, /welcomeToastOpen/);
  assert.match(pillSrc, /inapp_toast_visibility/);
  const thirdPartySrc = fs.readFileSync(path.join(FE_DIR, 'components/ThirdPartyScriptsLoader.tsx'), 'utf8');
  assert.match(layoutSrc, /<ClientOnlyWidgets/);
  assert.match(thirdPartySrc, /scope:\s*['"]\/push\/onesignal\/['"]/);
  assert.match(headerSrc, /id="mobile-nav-drawer"/);
  assert.match(headerSrc, /aria-modal="true"/);
  assert.match(headerSrc, /inert/);
});

test('Lote 1E (M05-001/002/031/041/042): salarios reales, IRPF neto, widget seguro y API OpenAPI/CORS', () => {
  const madridNet = calculateSpanishNetSalary({ grossAnnual: 45000, region: 'madrid', payments: 12 });
  const catNet = calculateSpanishNetSalary({ grossAnnual: 45000, region: 'cataluna', payments: 14 });
  assert.ok(madridNet.netAnnual > 31000 && madridNet.netAnnual < 37000);
  assert.ok(madridNet.netAnnual > catNet.netAnnual, 'Madrid debe tener menor carga autonómica IRPF que Cataluña');
  assert.equal(madridNet.netMonthly * 12 <= madridNet.netAnnual + 12, true);
  assert.equal(catNet.payments, 14);
  assert.equal(WIDGET_TECHS.length, 25);
  assert.equal(WIDGET_CITIES.length, 12);
  assert.equal(resolveWidgetTech('nodejs')?.slug, 'node');
  assert.equal(resolveWidgetCity('madrid')?.label, 'Madrid');

  const salariosLibSrc = fs.readFileSync(path.join(FE_DIR, 'lib/salarios.ts'), 'utf8');
  const salNivelSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/salarios/[tecnologia]/[ciudad]/[nivel]/page.tsx'), 'utf8');
  const salCalcSrc = fs.readFileSync(path.join(FE_DIR, 'components/SalariosCalculator.tsx'), 'utf8');
  const cuantoGanaSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/cuanto-gana/[rol]/page.tsx'), 'utf8');
  const rankingSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/ranking-empresas-it/page.tsx'), 'utf8');
  const empresasSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/empresas/page.tsx'), 'utf8');
  const widgetApiSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/widget/route.ts'), 'utf8');
  const widgetPageSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/herramientas/widget-empleo/page.tsx'), 'utf8');
  const salariosApiSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/salarios/route.ts'), 'utf8');
  const apiDocsSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/api-docs/page.tsx'), 'utf8');
  const openApiSrc = fs.readFileSync(path.join(FE_DIR, 'app/api-docs/openapi.json/route.ts'), 'utf8');

  assert.match(salariosLibSrc, /getTechSalaryTitleFilter/);
  assert.equal(salNivelSrc.includes('$2') && salNivelSrc.includes('title ILIKE $2') && !salNivelSrc.includes('getTechSalaryTitleFilter'), false);
  assert.match(salCalcSrc, /calculateSpanishNetSalary/);
  assert.match(cuantoGanaSrc, /calculateSpanishNetSalary/);
  assert.match(rankingSrc, /ranking:empresas_it:v2/);
  assert.match(empresasSrc, /empresas:directory:v2/);
  assert.match(widgetApiSrc, /escapeWidgetHtml/);
  assert.match(widgetApiSrc, /frame-ancestors \*/);
  assert.match(widgetPageSrc, /<iframe/);
  assert.match(salariosApiSrc, /Access-Control-Allow-Origin/);
  assert.match(salariosApiSrc, /searchParams\.get\('city'\)/);
  assert.match(apiDocsSrc, /openapi\.json/);
  // R3-M05-002: OpenAPI 3.1 centralizado en lib/apiSpec.ts
  assert.match(openApiSrc, /buildOpenApiSpec/);
});

test('Lote 1E (M06-001/002/017/018/019/031): sitemaps, canibalización, moderación pSEO y hreflang', () => {
  const editorialXmlSrc = fs.readFileSync(path.join(FE_DIR, 'app/sitemaps/editorial.xml/route.ts'), 'utf8');
  const pseoXmlSrc = fs.readFileSync(path.join(FE_DIR, 'app/sitemaps/categories-pseo.xml/route.ts'), 'utf8');
  const newsXmlSrc = fs.readFileSync(path.join(FE_DIR, 'app/sitemap-news.xml/route.ts'), 'utf8');
  const sitemapIdxSrc = fs.readFileSync(path.join(FE_DIR, 'app/sitemap.xml/route.ts'), 'utf8');
  const empleoTechSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/empleo-tech/[ciudad]/page.tsx'), 'utf8');
  const sectorPageSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/trabajos/[sector]/page.tsx'), 'utf8');
  const cityCompSrc = fs.readFileSync(path.join(FE_DIR, 'components/CityLandingPage.tsx'), 'utf8');
  const remoteCountrySrc = fs.readFileSync(path.join(FE_DIR, 'components/RemoteCountryLandingPage.tsx'), 'utf8');
  const empRemSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/empresas-remotas/page.tsx'), 'utf8');
  const trabajoRemSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/trabajo-remoto/page.tsx'), 'utf8');
  const primerEmpSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/primer-empleo-it/[tech]/page.tsx'), 'utf8');

  assert.equal(editorialXmlSrc.includes("'/afiliados-empresa'"), false);
  assert.match(editorialXmlSrc, /getNewsletterEditions/);
  assert.match(pseoXmlSrc, /\/primer-empleo-it\//);
  assert.match(pseoXmlSrc, /\/trabajo-freelance-it\//);
  assert.match(pseoXmlSrc, /\/trabajos\/\$\{slug\}\/empresas/);
  assert.doesNotMatch(pseoXmlSrc, /\/empleadores\//);
  assert.match(newsXmlSrc, /post_type = 'news'/);
  assert.match(newsXmlSrc, /revalidate = 1800/);
  assert.match(sitemapIdxSrc, /recentNewsCount > 0/);

  assert.match(empleoTechSrc, /permanentRedirect/);
  assert.equal(empleoTechSrc.includes("'Softtek'"), false);
  assert.match(sectorPageSrc, /ACTIVE_MODERATED_JOB_SQL/);
  assert.equal(sectorPageSrc.includes('getFallbackJobs'), false);

  assert.equal(cityCompSrc.includes("'38.500€'"), false);
  assert.equal(remoteCountrySrc.includes("'48.000€'"), false);
  assert.equal(empRemSrc.includes('44.500 €'), false);
  assert.equal(trabajoRemSrc.includes("'42.000€'"), false);
  assert.equal(primerEmpSrc.includes("'22.000€ - 28.000€'"), false);

  for (const rel of [
    'app/(es)/recursos/page.tsx',
    'app/(es)/recursos/[tech]/page.tsx',
    'app/(es)/recursos/guia-entrevistas/page.tsx',
    'app/(es)/recursos/guia-salarios-it/page.tsx',
    'app/(es)/recursos/plantillas-cv/page.tsx',
    'app/(es)/recursos/portfolio/page.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FE_DIR, rel), 'utf8');
    assert.doesNotMatch(src, /canonicalUrl\s*=\s*`[^`]*\?lang=en/, `canonical duplicado ?lang=en presente en ${rel}`);
  }
});
