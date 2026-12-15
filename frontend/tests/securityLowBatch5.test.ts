import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

import {
  getSensitiveCookieName,
  readCookieWithLegacyFallback,
} from '../lib/cookieNames';
import {
  closeLocalRedisPoolForTests,
  RateLimiter,
} from '../lib/rate-limit';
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
  assert.match(dbSrc, /DB_SSL_REJECT_UNAUTHORIZED=false/);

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

  // 053 & 072
  assert.match(revalidateSrc, /LOOPBACK_IPS/);
  assert.match(revalidateSrc, /x-verified-client-ip/);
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
  assert.match(deploySrc, /chmod -R g\+rwX "\$\{APP_DIR\}\/frontend\/\.next\/cache" "\$\{APP_DIR\}\/frontend\/\.next\/server"/);
});

test('SQL ESCAPE clauses use double backslash and deploy grants route-cache write permissions', () => {
  const sqlFiles = [
    'lib/salarios.ts',
    'lib/jobFiltersSql.ts',
    'app/feed.xml/route.ts',
    'app/trabajos/informatica-tecnologia/page.tsx',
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
