import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';

import { isPrivateOrReservedIp } from '../lib/urlSafetyServer';
import { isValidApiOrigin } from '../lib/urlSafety';
import { escapeLikePattern } from '../lib/sqlUtils';
import { buildJobFiltersWhere } from '../lib/jobFiltersSql';
import { sanitizeMarkdownHtml } from '../lib/htmlSanitize';
import {
  createSignedRecruiterCookieToken,
  verifySignedRecruiterCookieToken,
  RECRUITER_SESSION_TTL_MS,
} from '../lib/recruiterSessionPure';

const FRONTEND_ROOT = fs.existsSync(path.join(process.cwd(), 'app'))
  ? process.cwd()
  : path.join(process.cwd(), 'frontend');

test('SEC-2026-048: isPrivateOrReservedIp bloquea IPv4-mapped IPv6 CGNAT/hex/NAT64/multicast', () => {
  for (const ip of [
    '::ffff:100.121.196.18',
    '::ffff:172.16.5.4',
    '::ffff:7f00:1',
    '64:ff9b::10.0.0.1',
    'ff02::1',
    'fe80::1',
  ]) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Esperaba bloqueo para ${ip}`);
  }
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  assert.equal(isPrivateOrReservedIp('2606:4700:4700::1111'), false);
});

test('SEC-2026-049: isValidApiOrigin rechaza localhost en NODE_ENV=production', () => {
  const prevEnv = process.env.NODE_ENV;
  (process.env as any).NODE_ENV = 'production';
  try {
    const req = new Request('https://portalempleoit.com/api/checkout', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    });
    assert.equal(isValidApiOrigin(req, 'https://portalempleoit.com'), false);

    const okReq = new Request('https://portalempleoit.com/api/checkout', {
      method: 'POST',
      headers: { origin: 'https://portalempleoit.com' },
    });
    assert.equal(isValidApiOrigin(okReq, 'https://portalempleoit.com'), true);
  } finally {
    (process.env as any).NODE_ENV = prevEnv;
  }
});

test('SEC-2026-066: cookie HttpOnly de recruiter firma/valida sin sessionStorage en clientes', () => {
  const secret = 'recruiter_session_test_secret_32bytes!!';
  const issuedAt = 1_700_000_000_000;
  const tok = createSignedRecruiterCookieToken('HR@EmpresaIT.es', issuedAt, secret);
  const parsed = verifySignedRecruiterCookieToken(tok, issuedAt + 5000, secret);
  assert.ok(parsed);
  assert.equal(parsed.email, 'hr@empresait.es');

  assert.equal(
    verifySignedRecruiterCookieToken(tok, issuedAt + RECRUITER_SESSION_TTL_MS + 1, secret),
    null
  );
  assert.equal(verifySignedRecruiterCookieToken(`${tok}x`, issuedAt + 5000, secret), null);

  for (const rel of ['app/(es)/empresa-dashboard/page.tsx', 'app/(es)/afiliados-empresa/page.tsx']) {
    const content = fs.readFileSync(path.join(FRONTEND_ROOT, rel), 'utf-8');
    assert.equal(content.includes('sessionStorage'), false, `${rel} no debe usar sessionStorage`);
    assert.equal(content.includes('localStorage'), false, `${rel} no debe usar localStorage`);
  }
});

test('SEC-2026-068 & SEC-2026-070: escapeLikePattern neutraliza comodines y OG de ofertas usa nodejs sin db_proxy.php', () => {
  assert.equal(escapeLikePattern('100%_react\\next'), '100\\%\\_react\\\\next');

  const ogContent = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'app/job/[id]/opengraph-image.tsx'),
    'utf-8'
  );
  assert.match(ogContent, /export const runtime = 'nodejs'/);
  assert.equal(ogContent.includes('db_proxy.php'), false);
});

test('SQLi & XSS defense: buildJobFiltersWhere parametriza payloads y sanitizeMarkdownHtml limpia vectores XSS', () => {
  const sqliQuery = "' OR 1=1 --; DROP TABLE jobs;";
  const sqliLoc = "Madrid%' UNION SELECT password_hash FROM users--";
  const { whereSql, params } = buildJobFiltersWhere({
    query: sqliQuery,
    location: sqliLoc,
    minSalary: 40000,
    modality: 'remoto',
  });

  assert.equal(whereSql.includes('DROP TABLE'), false);
  assert.equal(whereSql.includes('UNION SELECT'), false);
  assert.equal(whereSql.includes('OR 1=1'), false);
  assert.ok(params.some((p) => typeof p === 'string' && p.includes('drop table')));
  assert.ok(params.some((p) => typeof p === 'string' && p.includes('union select')));

  const dirtyHtml = '<p>Hola</p><img src=x onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">click</a>';
  const cleanHtml = sanitizeMarkdownHtml(dirtyHtml);
  assert.equal(cleanHtml.includes('<script'), false);
  assert.equal(cleanHtml.includes('onerror'), false);
  assert.equal(cleanHtml.includes('javascript:'), false);
  assert.match(cleanHtml, /<p>Hola<\/p>/);
});

test('M01-001 & M01-002: búsqueda incluye title_es/description_snippet_es y experiencia usa seniority_level + límites de palabra', () => {
  const ft = buildJobFiltersWhere({ query: 'desarrollador', experience: 'senior' });
  assert.match(ft.whereSql, /MATCH\(title, title_es, company, description_snippet, description_snippet_es\)/);
  assert.match(ft.whereSql, /seniority_level IN \('senior', 'lead'\)/);
  assert.equal(ft.whereSql.includes("LIKE '%sr%'"), false);

  const likeFallback = buildJobFiltersWhere({ query: 'desarrollador', experience: 'junior' }, 1, false, false);
  assert.match(likeFallback.whereSql, /LOWER\(COALESCE\(title_es, ''\)\) LIKE/);
  assert.match(likeFallback.whereSql, /LOWER\(COALESCE\(description_snippet_es, ''\)\) LIKE/);
  assert.equal(likeFallback.whereSql.includes('seniority_level'), false);
  assert.equal(likeFallback.whereSql.includes("LIKE '%jr%'"), false);

  const onsite = buildJobFiltersWhere({ modality: 'presencial' });
  assert.match(onsite.whereSql, /work_mode = 'onsite' OR \(work_mode IS NULL AND/);
});
