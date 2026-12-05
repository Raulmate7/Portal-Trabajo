import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { safeJsonLdString } from '../lib/constants';
import { canOverrideEmailSuppression } from '../lib/emailSync';

const FRONTEND_ROOT = fs.existsSync(path.join(process.cwd(), 'app'))
  ? process.cwd()
  : path.resolve(__dirname, '..', '..');

function walkTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsx(full));
    else if (entry.isFile() && entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

test('SEC-2026-044: safeJsonLdString neutraliza </script> y ningún TSX usa JSON.stringify dentro de dangerouslySetInnerHTML', () => {
  const serialized = safeJsonLdString({ title: '</script><script>alert(1)</script>' });
  assert.equal(serialized.includes('</script>'), false);
  assert.ok(serialized.includes('\\u003c/script\\u003e'));

  const files = [...walkTsx(path.join(FRONTEND_ROOT, 'app')), ...walkTsx(path.join(FRONTEND_ROOT, 'components'))];
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const dangerousMatch = src.match(/dangerouslySetInnerHTML=\{\{\s*__html:\s*JSON\.stringify\(/g);
    assert.equal(dangerousMatch, null, `Uso inseguro de JSON.stringify en dangerouslySetInnerHTML: ${file}`);
  }
});

test('SEC-2026-031: canOverrideEmailSuppression protege bajas RGPD Art. 17 frente a registros o confirmaciones sin verificación', () => {
  assert.equal(canOverrideEmailSuppression(null, { emailVerified: false }), true);
  assert.equal(
    canOverrideEmailSuppression('gdpr_erasure', { emailVerified: false, authenticatedUserAction: true }),
    false
  );
  assert.equal(
    canOverrideEmailSuppression('account_deleted_gdpr', { emailVerified: false, doubleOptInConfirmed: true }),
    false
  );
  assert.equal(
    canOverrideEmailSuppression('gdpr_erasure', { emailVerified: true, authenticatedUserAction: false }),
    false
  );
  assert.equal(
    canOverrideEmailSuppression('gdpr_erasure', { emailVerified: true, authenticatedUserAction: true }),
    true
  );
  assert.equal(
    canOverrideEmailSuppression('unsubscribe', { emailVerified: false, authenticatedUserAction: false }),
    false
  );
  assert.equal(
    canOverrideEmailSuppression('unsubscribe', { doubleOptInConfirmed: true }),
    true
  );
});

test('SEC-2026-020: getCurrentUser exige INNER JOIN user_sessions vigente y persistencia fail-closed', () => {
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib/userAuth.ts'), 'utf8');
  assert.equal(src.includes('LEFT JOIN user_sessions'), false);
  assert.ok(src.includes('INNER JOIN user_sessions'));
  assert.ok(src.includes('AND s.revoked = FALSE'));
  assert.ok(src.includes('AND s.expires_at > $3'));
  assert.equal(/catch\s*\([^)]*\)\s*\{\s*console\.error\('Error al persistir user_sessions:'/.test(src), false);
});

test('SEC-2026-030 & SEC-2026-032: acciones internas fuera de use-server y analítica B2B restringida a status=aprobado', () => {
  const actionsSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'app/actions.ts'), 'utf8');
  assert.equal(/export\s+async\s+function\s+revokeSecureToken\b/.test(actionsSrc), false);
  assert.equal(/export\s+async\s+function\s+validateCandidateToken\b/.test(actionsSrc), false);
  assert.ok(/export\s+async\s+function\s+logoutMagicSession\b/.test(actionsSrc));
  assert.ok(/s\.status\s*=\s*'aprobado'/.test(actionsSrc));
  assert.ok(/status\s*=\s*'aprobado'/.test(actionsSrc));
});

test('SEC-2026-033, SEC-2026-045 & SEC-2026-046: unsubscribe idempotente, matcher sin bypass de extensión y sandbox SVG', () => {
  const unsubSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'app/api/unsubscribe/route.ts'), 'utf8');
  assert.ok(unsubSrc.includes('ON DUPLICATE KEY UPDATE'));

  const mwSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'middleware.ts'), 'utf8');
  const matcherMatch = mwSrc.match(/matcher:\s*\[\s*\/\*[\s\S]*?\*\/\s*'([^']+)'/);
  assert.ok(matcherMatch, 'No se pudo extraer matcher de middleware.ts');
  const matcherRe = new RegExp(`^${matcherMatch[1].replace(/\\\\/g, '\\')}$`);
  assert.equal(matcherRe.test('/trabajos/react.png'), true);
  assert.equal(matcherRe.test('/blog/guia.svg'), true);
  assert.equal(matcherRe.test('/_next/static/chunk.js'), false);
  assert.equal(matcherRe.test('/favicon.ico'), false);
  assert.equal(matcherRe.test('/robots.txt'), false);
  assert.equal(matcherRe.test('/og-image.png'), false);

  const logoSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'app/api/company-logo/route.ts'), 'utf8');
  assert.ok(logoSrc.includes('ALLOWED_RASTER_MIME_TYPES'));
  assert.equal(logoSrc.includes("contentType.startsWith('image/')"), false);
  assert.ok(logoSrc.includes('sandbox'));
});
