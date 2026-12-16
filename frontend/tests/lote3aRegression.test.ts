import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveTechTaxonomy,
  resolveCanonicalSalarySlug,
  resolveCanonicalJobsSlug,
  TECH_TAXONOMY,
} from '../lib/techTaxonomy';
import { generateReportToken, verifyReportToken } from '../lib/reportToken';
import { resolveReferrerEmailFromCookie, encryptReferralCode } from '../lib/referral';
import { escapeCsvCell } from '../lib/paymentsLedgerPure';
import { TECH_AFFILIATE_COURSE_DEFS, getPlatziUrl } from '../lib/affiliates';

const FRONTEND_DIR = fs.existsSync(path.join(process.cwd(), 'app'))
  ? process.cwd()
  : path.join(process.cwd(), 'frontend');

test('M05-050: techTaxonomy resuelve aliases y slugs canonicos sin divergencias', () => {
  assert.equal(resolveCanonicalSalarySlug('golang'), 'go');
  assert.equal(resolveCanonicalSalarySlug('dotnet'), 'csharp');
  assert.equal(resolveCanonicalSalarySlug('c#'), 'csharp');
  assert.equal(resolveCanonicalSalarySlug('nodejs'), 'node');
  assert.equal(resolveCanonicalJobsSlug('ciberseguridad'), 'cybersecurity');
  assert.equal(resolveCanonicalJobsSlug('k8s'), 'kubernetes');
  assert.ok(TECH_TAXONOMY.length >= 25);
  assert.ok(resolveTechTaxonomy('Spring Boot'));
});

test('M03-039: generateReportToken y verifyReportToken emiten jti y rechazan formato legado con :', () => {
  const token = generateReportToken('user@example.com', 'full', 'cs_test_123');
  const verified = verifyReportToken(token);
  assert.equal(verified.valid, true);
  assert.equal(verified.email, 'user@example.com');
  assert.equal(verified.plan, 'full');
  assert.equal(verified.sessionId, 'cs_test_123');
  assert.ok(verified.jti && verified.jti.length >= 16);

  const legacyToken = Buffer.from('user@example.com:full:9999999999999:deadbeef', 'utf8').toString('base64url');
  assert.equal(verifyReportToken(legacyToken).valid, false);
});

test('M02-049: resolveReferrerEmailFromCookie rechaza correo en texto plano y valida cookie cifrada', () => {
  assert.equal(resolveReferrerEmailFromCookie('plaintext@example.com'), null);
  const encrypted = encryptReferralCode('referrer@example.com');
  assert.equal(resolveReferrerEmailFromCookie(encrypted), 'referrer@example.com');
});

test('M03-043 & M05-015: catalogo unificado de afiliados y escapeCsvCell para exportaciones', () => {
  assert.ok(Array.isArray(TECH_AFFILIATE_COURSE_DEFS) && TECH_AFFILIATE_COURSE_DEFS.length >= 4);
  assert.match(getPlatziUrl('cursos/python'), /^https:\/\/platzi\.com/);
  assert.equal(escapeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(escapeCsvCell('42000'), '42000');
});

test('Lote 3A contracts: PayPal retirado, HowTo sin vacios, Convertirse deduplicado y API salarios con CSV', () => {
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'lib/paypal.ts')), false);
  const howtoSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'lib/howto.ts'), 'utf8');
  assert.doesNotMatch(howtoSrc, /url:\s*`\$\{item\.url\s*\|\|\s*''\}`/);
  const convertirseSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'lib/convertirse.ts'), 'utf8');
  assert.doesNotMatch(convertirseSrc, /^\s*'fullstack':\s*\{/m);
  const salariosApiSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app/api/salarios/route.ts'), 'utf8');
  assert.match(salariosApiSrc, /summaryMode === 'all'/);
  assert.match(salariosApiSrc, /formatMode === 'csv'/);
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'app/api/widget/badge.svg/route.ts')), true);
});
