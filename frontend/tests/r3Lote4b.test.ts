import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { translatePostgresToMysql } from '../lib/db';
import { isValidSpanishTaxId } from '../lib/legalConfig';
import { sanitizeMarkdownHtml } from '../lib/htmlSanitize';
import { formatJobDescriptionHtml, inferJobCountryCode } from '../lib/schemas/jobPosting';
import { buildComplexMarkdown } from '../lib/securityFindings';
import { redactSensitiveValues } from '../lib/securityLogger';
import { sanitizeNextUrl } from '../lib/urlSafety';
import { isPrivateOrReservedIp } from '../lib/urlSafetyServer';

const ROOT = path.resolve(process.cwd());

test('R3-M09-008: db.ts omite comentarios SQL, solo fallback ER_UNSUPPORTED_PS y sin PII en logs', () => {
  const { mysqlSql, mysqlParams } = translatePostgresToMysql(
    "SELECT /* $1 ILIKE 'x' */ * FROM jobs -- $2 ILIKE\nWHERE id = $1 AND title ILIKE $2",
    ['abc', '%py%']
  );
  assert.ok(mysqlSql.includes("/* $1 ILIKE 'x' */"));
  assert.ok(mysqlSql.includes('-- $2 ILIKE'));
  assert.ok(mysqlSql.includes('WHERE id = ? AND title LIKE ?'));
  assert.deepEqual(mysqlParams, ['abc', '%py%']);

  const src = fs.readFileSync(path.join(ROOT, 'lib/db.ts'), 'utf8');
  assert.ok(src.includes("execErr?.code === 'ER_UNSUPPORTED_PS'"));
  assert.ok(!src.includes('sendProxyRequest'));
  assert.ok(src.includes('payments_ledger'));
  assert.ok(src.includes('user_sessions'));
});

test('R3-M09-009: redis.ts usa SSCAN paginado y versionado de tag, revalidate valida paths', () => {
  const redisSrc = fs.readFileSync(path.join(ROOT, 'lib/redis.ts'), 'utf8');
  assert.ok(redisSrc.includes("'SSCAN'"));
  assert.ok(redisSrc.includes("'INCR', verKey"));
  assert.ok(redisSrc.includes("'GT'"));
  assert.ok(!redisSrc.includes("'SMEMBERS'"));

  const revSrc = fs.readFileSync(path.join(ROOT, 'app/api/internal/revalidate/route.ts'), 'utf8');
  assert.ok(revSrc.includes('SAFE_REVALIDATE_PATH_RE'));
  assert.ok(revSrc.includes('status: 429'));
});

test('R3-M09-015: redactSensitiveValues y buildComplexMarkdown limpian secretos/JWT/PEM', () => {
  const raw =
    're_abcdefghij1234567890 Bearer tok123 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghij1234567890 user@test.com';
  const redacted = redactSensitiveValues(raw);
  assert.ok(!redacted.includes('re_abcdefghij1234567890'));
  assert.ok(!redacted.includes('tok123'));
  assert.ok(!redacted.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(!redacted.includes('user@test.com'));

  const md = buildComplexMarkdown([
    {
      id: 1,
      fingerprint: 'fp',
      agent_key: 'sec_codeguard',
      domain: 'security',
      check_id: 'chk',
      target: 'file.ts',
      severity: 'high',
      complexity: 'high',
      status: 'open',
      title: 'Leak re_secret12345678901234',
      details: { note: 'contact alice@example.org', token: 're_secret12345678901234' },
      remediation: 'Fix it',
      occurrences: 1,
      first_seen_at: '2026-12-25',
      last_seen_at: '2026-12-25',
      resolved_at: null,
      resolution_note: null,
    },
  ]);
  assert.ok(!md.includes('re_secret12345678901234'));
  assert.ok(!md.includes('alice@example.org'));
});

test('R3-M09-016: jobPosting escapa HTML en fallback/interpolaciones y excluye remotive/workingnomads', () => {
  const html = formatJobDescriptionHtml('', '<script>x</script>', 'Acme & Co');
  assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt;'));
  assert.ok(html.includes('Acme &amp; Co'));
  assert.equal(inferJobCountryCode('Remote', 'remotive'), 'ES');
  assert.equal(inferJobCountryCode('Remote', 'workingnomads'), 'ES');
  assert.equal(inferJobCountryCode('Remote', 'remoteok'), 'US');
});

test('R3-M09-027: IPv6 NAT64 local/6to4/Teredo bloqueadas y sanitizeNextUrl anti doble-codificacion', () => {
  assert.equal(isPrivateOrReservedIp('64:ff9b:1::1'), true);
  assert.equal(isPrivateOrReservedIp('2002:7f00:1::1'), true);
  assert.equal(isPrivateOrReservedIp('2001:0:4136:e378:8000:63bf:3fff:fdd2'), true);
  assert.equal(isPrivateOrReservedIp('2606:4700:4700::1111'), false);

  assert.equal(sanitizeNextUrl('/%252f%252fevil.com'), '/mi-perfil');
  assert.equal(sanitizeNextUrl('/%09/evil.com'), '/mi-perfil');
  assert.equal(sanitizeNextUrl('/\uff0fevil.com'), '/mi-perfil');
  assert.equal(sanitizeNextUrl('/ofertas-guardadas'), '/ofertas-guardadas');
});

test('R3-M09-029: sanitizeMarkdownHtml no añade nofollow ugc a portalempleoit.com y valida NIF/NIE/CIF', () => {
  const internal = sanitizeMarkdownHtml('<a href="https://portalempleoit.com/trabajos/python">Python</a>');
  assert.ok(!internal.includes('nofollow'));
  assert.ok(!internal.includes('ugc'));

  const external = sanitizeMarkdownHtml('<a href="https://example.org/doc">Doc</a>');
  assert.ok(external.includes('nofollow'));
  assert.ok(external.includes('ugc'));

  assert.equal(isValidSpanishTaxId('12345678Z'), true);
  assert.equal(isValidSpanishTaxId('X1234567L'), true);
  assert.equal(isValidSpanishTaxId('B12345678'), true);
  assert.equal(isValidSpanishTaxId('pendiente'), false);
});

test('R3-M09-012 / 017 / 022 / 028 / 030: guardrails de código', () => {
  const tc = fs.readFileSync(path.join(ROOT, 'app/api/track-click/route.ts'), 'utf8');
  assert.ok(!tc.includes('isDuplicateClick'));
  assert.ok(tc.includes('CANONICAL_REDIRECT_BASE'));

  const to = fs.readFileSync(path.join(ROOT, 'app/api/track-open/route.ts'), 'utf8');
  assert.ok(!to.includes('isDuplicateOpen'));

  const cb = fs.readFileSync(path.join(ROOT, 'components/CookieBanner.tsx'), 'utf8');
  assert.ok(!cb.includes('offsetParent !== null'));
  assert.ok(cb.includes('getClientRects().length > 0'));

  const rgpd = fs.readFileSync(path.join(ROOT, 'components/RgpdFirstLayerNotice.tsx'), 'utf8');
  assert.ok(rgpd.includes('Legitimación:'));
  assert.ok(rgpd.includes('rel="noopener noreferrer"'));

  const contacto = fs.readFileSync(path.join(ROOT, 'app/(es)/contacto/page.tsx'), 'utf8');
  assert.ok(contacto.includes("'/en'"));
  assert.ok(contacto.includes('[0-9a-f-]{1,64}'));

  const cn = fs.readFileSync(path.join(ROOT, 'lib/cookieNames.ts'), 'utf8');
  assert.ok(cn.includes("ALLOW_LEGACY_COOKIE_NAMES === 'true'"));

  const mw = fs.readFileSync(path.join(ROOT, 'middleware.ts'), 'utf8');
  assert.ok(!mw.includes('clearStaleUserCookie'));
});
