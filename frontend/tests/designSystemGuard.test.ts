import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const FRONTEND_DIR = fs.existsSync(path.join(process.cwd(), 'app'))
  ? process.cwd()
  : path.join(process.cwd(), 'frontend');

function walkTsxFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsxFiles(full));
    } else if (entry.isFile() && /\.(tsx|ts)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

test('M04-047 & M04-048 & M04-050: DESIGN.md tokens, design.json, surface briefs y regla No-Violet', () => {
  const globalsCss = fs.readFileSync(path.join(FRONTEND_DIR, 'app/globals.css'), 'utf8');
  assert.match(globalsCss, /--p-inv-emerald:\s*#34d399;/);
  assert.match(globalsCss, /--p-inv-border:/);
  assert.match(globalsCss, /\.btn-primary[\s\S]*color:\s*var\(--p-action-ink\)/);

  const designJsonRaw = fs.readFileSync(path.join(FRONTEND_DIR, '.impeccable/design.json'), 'utf8');
  const designJson = JSON.parse(designJsonRaw);
  const componentNames = (designJson.components || []).map((c: { name?: string }) => c.name);
  assert.equal(componentNames.includes('Theme Switcher'), true);
  assert.equal(componentNames.includes('Accessible Modal'), true);
  assert.doesNotMatch(designJsonRaw, /ds-btn-primary|ds-ledger-card/);

  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, '.impeccable/surfaces/publish-b2b.md')), true);
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, '.impeccable/surfaces/candidate-profile.md')), true);

  const uiFiles = [
    ...walkTsxFiles(path.join(FRONTEND_DIR, 'app')),
    ...walkTsxFiles(path.join(FRONTEND_DIR, 'components')),
  ];
  const noVioletRe = /\b(?:bg|text|border|from|to|via)-(?:indigo|violet|purple)-\d{2,3}\b/;
  for (const abs of uiFiles) {
    const src = fs.readFileSync(abs, 'utf8');
    assert.doesNotMatch(
      src,
      noVioletRe,
      `Regla No-Violet violada en ${path.relative(FRONTEND_DIR, abs)}`
    );
  }
});

test('M01-015/029/031/037 & M05-049 & M06-013/014/027/048 & M08-047: contratos Lote 4A-1', () => {
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'lib/mockJobs.ts')), false);
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'components/ResourceCard.tsx')), false);

  const typesJob = fs.readFileSync(path.join(FRONTEND_DIR, 'types/job.ts'), 'utf8');
  assert.match(typesJob, /export interface JobSummary/);
  assert.match(typesJob, /export interface JobDetail/);

  const notFoundSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app/(es)/not-found.tsx'), 'utf8');
  assert.match(notFoundSrc, /NotFoundContextualCta/);
  assert.match(notFoundSrc, /\/ofertas-hoy/);
  assert.match(notFoundSrc, /\/mejores-ofertas-semana/);

  const faqClientSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'components/FaqClient.tsx'), 'utf8');
  assert.doesNotMatch(faqClientSrc, /text\.includes\(/);

  const noticiasOg = fs.readFileSync(path.join(FRONTEND_DIR, 'app/noticias/[slug]/opengraph-image.tsx'), 'utf8');
  assert.match(noticiasOg, /TENDENCIAS IT/);
  assert.doesNotMatch(noticiasOg, /export \{ default.*\} from/);

  const homeOg = fs.readFileSync(path.join(FRONTEND_DIR, 'app/opengraph-image.tsx'), 'utf8');
  assert.match(homeOg, /ACTIVE_MODERATED_JOB_SQL|moderation_status/);
  assert.match(homeOg, /RELEVANT_IT_SCOPE_SQL/);
  assert.match(homeOg, /buildOgFontsOption/);

  const oficinaSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app/(es)/admin/oficina/OficinaPixelScene.tsx'), 'utf8');
  assert.match(oficinaSrc, /prefers-reduced-motion/);
  assert.match(oficinaSrc, /visibilitychange/);
  assert.match(oficinaSrc, /nowMs - lastDrawMs >= 250/);
});
