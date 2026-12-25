import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { parseValidConsent, CONSENT_MAX_AGE_MS } from '../lib/consent';
import { sanitizeMarkdownHtml } from '../lib/htmlSanitize';
import { BREAK_UI_JOBS_WORST } from '../lib/breakUiFixtures';

test('R3-M04-006: parseValidConsent enforces 365-day expiration and boolean normalization', () => {
  const now = Date.now();
  assert.deepEqual(parseValidConsent(null, now), {
    analytics: false,
    advertising: false,
    notifications: false,
  });
  assert.deepEqual(
    parseValidConsent(
      JSON.stringify({ analytics: true, advertising: 'true', notifications: false, updatedAt: now - 1000 }),
      now
    ),
    { analytics: true, advertising: false, notifications: false }
  );
  assert.deepEqual(
    parseValidConsent(
      JSON.stringify({ analytics: true, advertising: true, notifications: true, updatedAt: now - CONSENT_MAX_AGE_MS - 1 }),
      now
    ),
    { analytics: false, advertising: false, notifications: false }
  );
});

test('R3-M04-015: sanitizeMarkdownHtml downgrades <h1> to <h2> and strips UI-redressing classes', () => {
  const dirty = '<h1 class="fixed inset-0 z-50 bg-white">Título inyectado</h1><p class="sr-only text-sm">Hola</p>';
  const clean = sanitizeMarkdownHtml(dirty);
  assert.doesNotMatch(clean, /<h1/i);
  assert.match(clean, /<h2>Título inyectado<\/h2>/i);
  assert.doesNotMatch(clean, /fixed/);
  assert.doesNotMatch(clean, /inset-0/);
  assert.doesNotMatch(clean, /z-50/);
  assert.doesNotMatch(clean, /sr-only/);
});

test('R3-M04-026: BREAK_UI_JOBS_WORST includes RTL, ZWJ emoji, multi-currency and javascript: URI', () => {
  const joined = JSON.stringify(BREAK_UI_JOBS_WORST);
  assert.match(joined, /شركة التقنية/);
  assert.match(joined, /javascript:alert\(1\)/);
  assert.match(joined, /£95,000/);
  assert.match(joined, /\$140,000/);
});

test('R3-M04 contract checks across ThemeSwitcher, Header, Footer, Offline, Modals, CSS and Next config', () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  // R3-M04-005
  const themeSrc = read('components/ThemeSwitcher.tsx');
  assert.equal(themeSrc.includes('text-[12px]'), false);
  assert.equal(themeSrc.includes('border-white/15'), false);
  assert.equal(themeSrc.includes('portal_theme_changed'), true);
  assert.equal(themeSrc.includes('min-h-[44px]'), true);

  // R3-M04-006
  const scriptsSrc = read('components/ThirdPartyScriptsLoader.tsx');
  assert.equal(scriptsSrc.includes("from '@/lib/consent'"), true);
  assert.equal(scriptsSrc.includes('usePathname'), true);

  // R3-M04-007/008/009/018/023
  const headerSrc = read('components/Header.tsx');
  assert.equal(headerSrc.includes('prefetch={true}'), false);
  assert.equal(headerSrc.includes("viewportSlot === 'desktop-xl'"), true);
  assert.equal(headerSrc.includes('portal-global-overlays'), true);
  assert.equal(headerSrc.includes('offsetParent'), false);
  assert.equal(headerSrc.includes('href="#main-content"'), true);
  assert.equal(headerSrc.includes('text-[12px]'), false);
  assert.equal(headerSrc.includes('compact={true}'), true);

  // R3-M04-011
  const widgetsHost = read('components/ClientOnlyWidgets.tsx');
  assert.equal(widgetsHost.includes('id="portal-global-overlays"'), true);
  assert.equal(widgetsHost.includes('isFocusedFlow'), true);
  assert.equal(widgetsHost.includes('hasRealStickyAdInventory'), true);

  // R3-M04-012
  const offlineSrc = read('app/(es)/offline/page.tsx');
  assert.equal(offlineSrc.includes('useState<boolean>(false)'), true);
  assert.equal(offlineSrc.includes('offline-saved-jobs'), true);

  // R3-M04-013
  const exitSrc = read('components/ExitIntentPopup.tsx');
  assert.equal(exitSrc.includes('cookieBannerOpen'), true);
  assert.equal(exitSrc.includes('shadow-2xl'), false);
  assert.equal(exitSrc.includes('role="alert"'), true);
  assert.equal(exitSrc.includes('autoComplete="email"'), true);

  // R3-M04-014
  const inAppSrc = read('components/InAppNotification.tsx');
  assert.equal(inAppSrc.includes('.toUpperCase()'), false);
  assert.equal(inAppSrc.includes('document.hidden'), true);
  assert.equal(inAppSrc.includes('saveToastOpen'), true);

  // R3-M04-016
  const heroBg = read('components/HeroAmbientBackdrop.tsx');
  assert.equal(heroBg.includes('requestIdleCallback'), true);
  assert.equal(heroBg.includes('saveData'), true);
  assert.equal(heroBg.includes('focusin'), true);

  // R3-M04-017
  const shareSrc = read('components/ShareButton.tsx');
  assert.equal(shareSrc.includes('AccessibleModal'), true);
  assert.equal(shareSrc.includes('<h4'), false);
  assert.equal(shareSrc.includes('role="alert"'), true);

  // R3-M04-019
  const footerSrc = read('components/Footer.tsx');
  assert.equal(footerSrc.includes('min-h-[40px]'), false);
  assert.equal(footerSrc.includes('pointer:coarse'), true);

  // R3-M04-020
  const readingSrc = read('components/ReadingProgressBar.tsx');
  assert.equal(readingSrc.includes("querySelector<HTMLElement>('article')"), true);
  assert.equal(readingSrc.includes('transition-transform'), false);

  // R3-M04-021
  const globalsCss = read('app/globals.css');
  assert.equal(globalsCss.includes('color-scheme: light;'), true);
  assert.equal(globalsCss.includes('color-scheme: dark;'), true);
  assert.equal(globalsCss.includes('.btn-icon:active'), true);

  // R3-M04-022
  const nextCfg = read('next.config.ts');
  assert.equal(nextCfg.includes('logo.clearbit.com'), false);
  assert.equal(nextCfg.includes('reactStrictMode: true'), true);
  assert.equal(nextCfg.includes('icon\\\\.svg'), true);

  // R3-M04-010 & R3-M04-023/024
  const layoutSrc = read('components/BaseDocumentShell.tsx');
  assert.equal(layoutSrc.includes('safeJsonLdString'), false);
  assert.equal(layoutSrc.includes('id="main-content"'), true);
  assert.equal(layoutSrc.includes('appleWebApp'), true);
  assert.equal(layoutSrc.includes('lang={locale}'), true);
  assert.doesNotMatch(layoutSrc, /await\s+headers\(|from\s+['"]next\/headers['"]/);
  for (const loc of ['es', 'en', 'ca', 'eu']) {
    const grpLayout = read(`app/(${loc})/layout.tsx`);
    assert.equal(grpLayout.includes(`locale="${loc}"`), true);
    assert.equal(grpLayout.includes(`createBaseMetadata("${loc}")`), true);
  }

  const manifestSrc = read('public/manifest.json');
  assert.equal(manifestSrc.includes('"theme_color": "#eef0f3"'), true);

  const headScriptsSrc = read('lib/headScripts.ts');
  assert.equal(headScriptsSrc.includes("window.addEventListener('load'"), false);

  // R3-M04-025
  const bcSrc = read('components/Breadcrumbs.tsx');
  assert.equal(bcSrc.includes('Ruta de navegación'), true);
  assert.equal(bcSrc.includes('min-h-[44px]'), true);

  // R3-M04-026
  const devBreakSrc = read('components/DevBreakUiToggle.tsx');
  assert.equal(devBreakSrc.includes('theme_preference'), false);
  assert.equal(devBreakSrc.includes("localStorage.setItem('theme'"), true);

  // R3-M04-027
  const a11ySrc = read('app/(es)/accesibilidad/page.tsx');
  assert.equal(a11ySrc.includes('<time dateTime="2026-12">'), true);
  assert.equal(a11ySrc.includes('border-[var(--border-featured)]'), false);

  // R3-M04-029
  const widgetsSrc = read('components/Widgets.tsx');
  assert.equal(widgetsSrc.includes('rounded-xl'), false);
  const welcomeSrc = read('components/WelcomeToast.tsx');
  assert.equal(welcomeSrc.includes("e.key === 'Escape'"), true);
  assert.equal(welcomeSrc.includes('✕'), false);
});
