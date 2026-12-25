import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isValidJobId } from '../lib/sqlUtils';
import { sanitizeMarkdownHtml } from '../lib/htmlSanitize';
import { redactSensitiveValues } from '../lib/securityLogger';
import { isDuplicateEphemeralKey } from '../lib/metricsCollect';
import { decodeLegalValue, encodeLegalValue } from '../lib/legalConfig';

const FRONTEND_DIR = fs.existsSync(path.join(process.cwd(), 'app'))
  ? process.cwd()
  : path.join(process.cwd(), 'frontend');
const REPO_ROOT = path.resolve(FRONTEND_DIR, '..');

test('M09-018: isValidJobId rechaza IDs no válidos y getJobReactions usa caché Redis + guard', () => {
  assert.equal(isValidJobId('invalid;DROP TABLE jobs'), false);
  assert.equal(isValidJobId('12345'), true);
  assert.equal(isValidJobId('123e4567-e89b-12d3-a456-426614174000'), true);
  const actionsSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app/actions.ts'), 'utf8');
  assert.match(actionsSrc, /if \(!isValidJobId\(jobId\)\)/);
  assert.match(actionsSrc, /job:reactions:\$\{jobId\}/);
});

test('M09-029 & M09-048: htmlSanitize fuerza rel seguro en enlaces externos y redactSensitiveValues limpia claves LLM/Cloudflare', () => {
  const clean = sanitizeMarkdownHtml('<a href="https://example.org" target="_self">Web</a>');
  assert.doesNotMatch(clean, /target="_self"/);
  assert.match(clean, /rel="[^"]*noopener[^"]*noreferrer[^"]*nofollow[^"]*ugc[^"]*"/);

  const redacted = redactSensitiveValues('nvapi-1234567890abcdefghij12 sk-or-v1-1234567890abcdefghij12 cfat_1234567890abcdefghij12');
  assert.doesNotMatch(redacted, /nvapi-|sk-or-v1-|cfat_/);
  assert.match(redacted, /NVIDIA_KEY_REDACTED/);
  assert.match(redacted, /OPENROUTER_KEY_REDACTED/);
  assert.match(redacted, /CLOUDFLARE_TOKEN_REDACTED/);
});

test('M09-011/016/017/038/043/044/045 & M10-011/012/014/020/021/022/028/029/040: contratos Lote 3D', () => {
  const mwSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'middleware.ts'), 'utf8');
  assert.doesNotMatch(mwSrc, /fetch\([^)]*\/api\/auth\/session-check/);
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'app/(es)/login/LoginClient.tsx')), true);
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'app/(es)/registro/RegisterClient.tsx')), true);

  const trackClickSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app/api/track-click/route.ts'), 'utf8');
  assert.doesNotMatch(trackClickSrc, /\$\{cleanCampaign\}:click/);

  const contactoSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app/(es)/contacto/page.tsx'), 'utf8');
  assert.match(contactoSrc, /LEGAL_CONFIG\.nif/);

  const sobreSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app/(es)/sobre-nosotros/page.tsx'), 'utf8');
  assert.doesNotMatch(sobreSrc, /\*\*Raúl M\.\*\*/);
  assert.match(sobreSrc, /Cada 4 Horas/);

  const adminSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app/(es)/admin/page.tsx'), 'utf8');
  assert.match(adminSrc, /export const dynamic = 'force-dynamic'/);
  assert.match(adminSrc, /Promise\.allSettled/);

  const secLegalRoute = fs.readFileSync(path.join(FRONTEND_DIR, 'app/api/admin/seguridad-legal/route.ts'), 'utf8');
  assert.match(secLegalRoute, /legalConfigComplete/);
  assert.match(secLegalRoute, /complexity/);

  const secLegalClient = fs.readFileSync(path.join(FRONTEND_DIR, 'app/(es)/admin/seguridad-legal/SeguridadLegalClient.tsx'), 'utf8');
  assert.match(secLegalClient, /aria-modal="true"/);

  const tgAdmin = fs.readFileSync(path.join(FRONTEND_DIR, 'lib/telegramAdmin.ts'), 'utf8');
  assert.match(tgAdmin, /if \(!okDeleted\) continue/);

  const deepHealth = fs.readFileSync(path.join(FRONTEND_DIR, 'app/api/health/deep/route.ts'), 'utf8');
  assert.match(deepHealth, /redis_latency_ms/);
  assert.match(deepHealth, /node_rss_mb/);
  assert.match(deepHealth, /agents_fresh_hours/);

  const contentMetrics = fs.readFileSync(path.join(FRONTEND_DIR, 'app/api/metrics/content/route.ts'), 'utf8');
  assert.match(contentMetrics, /Buffer\.byteLength\(rawText, 'utf8'\) > 1024/);

  const tsconfig = JSON.parse(fs.readFileSync(path.join(FRONTEND_DIR, 'tsconfig.json'), 'utf8'));
  assert.equal(tsconfig.compilerOptions.target, 'ES2022');

  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'nginx.conf.template')), false);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'scripts/generate-admin-totp.mjs')), true);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'scripts/hardening/verify_server_posture.sh')), true);
});

test('M10-021: isDuplicateEphemeralKey deduplica correctamente en ventana RAM', async () => {
  const prevRedis = process.env.REDIS_URL;
  delete process.env.REDIS_URL;
  try {
    const map = new Map<string, number>();
    assert.equal(await isDuplicateEphemeralKey('test', 'k1', 60, map), false);
    assert.equal(await isDuplicateEphemeralKey('test', 'k1', 60, map), true);
  } finally {
    if (prevRedis) process.env.REDIS_URL = prevRedis;
  }
});

test('LSSI-CE anti-scraping: encodeLegalValue/decodeLegalValue evitan texto en claro en SSR y páginas legales usan noindex/nosnippet', () => {
  const sampleNif = '99999999X';
  const sampleAddress = 'Calle Ejemplo 99, Localidad';
  const encodedNif = encodeLegalValue(sampleNif);
  const encodedAddress = encodeLegalValue(sampleAddress);

  assert.notEqual(encodedNif, sampleNif);
  assert.ok(!encodedNif.includes(sampleNif));
  assert.ok(!encodedAddress.includes('Ejemplo'));
  assert.equal(decodeLegalValue(encodedNif), sampleNif);
  assert.equal(decodeLegalValue(encodedAddress), sampleAddress);

  for (const rel of ['app/(es)/aviso-legal/page.tsx', 'app/(es)/terminos/page.tsx', 'app/(es)/privacy/page.tsx']) {
    const src = fs.readFileSync(path.join(FRONTEND_DIR, rel), 'utf8');
    assert.match(src, /ProtectedLegalDisclosure/);
    assert.match(src, /index:\s*false/);
    assert.match(src, /nosnippet:\s*true/);
  }
});
