#!/usr/bin/env node
/**
 * R3-M04-028: Guardrail ligero sin dependencias externas para vigilar tokens de DESIGN.md.
 * Bloquea violaciones críticas (No-Violet, text-[10/11/12px] en archivos M04) y contraste WCAG AA.
 */
import fs from 'node:fs';
import path from 'node:path';

const FRONTEND_DIR = process.cwd();
const STRICT_MODE = process.argv.includes('--strict');

const CHECK_DIRS = ['app', 'components'];
const M04_STRICT_FILES = new Set([
  'components/ThemeSwitcher.tsx',
  'components/ExitIntentPopup.tsx',
  'components/InAppNotification.tsx',
  'components/WelcomeToast.tsx',
  'components/Widgets.tsx',
  'components/ShareButton.tsx',
  'components/Breadcrumbs.tsx',
  'components/ReadingProgressBar.tsx',
  'components/StickyMobileAd.tsx',
  'components/Header.tsx',
  'components/Footer.tsx',
  'public/sw.js',
]);

const NO_VIOLET_RE = /\b(?:bg|text|border|from|to|via)-(?:indigo|violet|purple)-\d{2,3}\b/;
const SUB_13PX_RE = /\btext-\[(?:10|11|12)px\]/;
const HEAVY_WEIGHT_RE = /\bfont-(?:bold|extrabold)\b/;

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(abs));
    } else if (/\.(tsx|jsx|js|ts)$/.test(entry.name)) {
      out.push(abs);
    }
  }
  return out;
}

function srgbChannel(v) {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function luminance(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * srgbChannel(r) + 0.7152 * srgbChannel(g) + 0.0722 * srgbChannel(b);
}

function contrastRatio(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const errors = [];
const warnings = [];

const files = CHECK_DIRS.flatMap((d) => walk(path.join(FRONTEND_DIR, d)));
const swPath = path.join(FRONTEND_DIR, 'public/sw.js');
if (fs.existsSync(swPath)) files.push(swPath);

for (const abs of files) {
  const rel = path.relative(FRONTEND_DIR, abs).replace(/\\/g, '/');
  const src = fs.readFileSync(abs, 'utf8');
  const isStrictFile = STRICT_MODE || M04_STRICT_FILES.has(rel);

  if (/\.(tsx|jsx)$/.test(rel) && NO_VIOLET_RE.test(src)) {
    errors.push(`[no-violet] ${rel}`);
  }
  if (isStrictFile && SUB_13PX_RE.test(src)) {
    errors.push(`[min-13px] ${rel}`);
  } else if (/\.(tsx|jsx)$/.test(rel) && SUB_13PX_RE.test(src)) {
    warnings.push(`[min-13px] ${rel}`);
  }
  if (isStrictFile && rel.startsWith('components/') && HEAVY_WEIGHT_RE.test(src)) {
    warnings.push(`[weight-500] ${rel}`);
  }
}

// Chequeo matemático de pares críticos de contraste WCAG AA
const criticalPairs = [
  ['light action button', '#ffffff', '#1f2de6', 4.5],
  ['dark action button', '#0a0d14', '#5ab9fc', 4.5],
  ['sw offline light button', '#ffffff', '#1f2de6', 4.5],
  ['sw offline dark button', '#0a0d14', '#5ab9fc', 4.5],
];
for (const [label, fg, bg, min] of criticalPairs) {
  const ratio = contrastRatio(fg, bg);
  if (ratio < min) {
    errors.push(`[wcag-contrast] ${label}: ${ratio.toFixed(2)}:1 < ${min}:1`);
  }
}

for (const w of warnings.slice(0, 20)) {
  console.warn(`WARN ${w}`);
}
if (warnings.length > 20) {
  console.warn(`WARN ...and ${warnings.length - 20} more non-blocking warnings`);
}

if (errors.length > 0) {
  for (const e of errors) console.error(`ERROR ${e}`);
  process.exit(1);
}

console.log(`check-design-tokens: OK (${files.length} files, ${warnings.length} warnings, 0 blocking errors)`);
