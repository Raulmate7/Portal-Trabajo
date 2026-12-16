import { test, expect } from '@playwright/test';

test.describe('CookieBanner RGPD y colector sin cookies', () => {
  test('bloquea GA4/OneSignal antes del consentimiento y envía pageview cookieless', async ({ page, context }) => {
    await context.clearCookies();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });
    });
    const collectedPayloads: Array<Record<string, unknown>> = [];

    await page.route('**/api/metrics/collect', async (route) => {
      try {
        const raw = route.request().postData() || '{}';
        collectedPayloads.push(JSON.parse(raw));
      } catch {}
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    });

    await page.goto('/', { waitUntil: 'networkidle' });

    await expect(page.getByText('Preferencias de privacidad y cookies')).toBeVisible();

    // Ningún script de GA4 o OneSignal debe haberse inyectado antes de aceptar
    const thirdPartyCount = await page
      .locator('script[src*="googletagmanager.com"], script[src*="onesignal.com"]')
      .count();
    expect(thirdPartyCount).toBe(0);

    // SiteMetricsTracker debe emitir beacon de pageview sin PII
    await expect.poll(() => collectedPayloads.length, { timeout: 5000 }).toBeGreaterThan(0);
    const firstBeacon = collectedPayloads[0];
    expect(firstBeacon.eventType).toBe('pageview');
    expect(firstBeacon.path).toBe('/');
    expect(firstBeacon).not.toHaveProperty('email');
    expect(firstBeacon).not.toHaveProperty('ip');

    // Rechazar no esenciales persiste preferencia y oculta el banner
    await page.getByRole('button', { name: /Rechazar no esenciales/i }).click();
    await expect(page.getByText('Preferencias de privacidad y cookies')).toBeHidden();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Preferencias de privacidad y cookies')).toBeHidden();
    const afterRejectCount = await page
      .locator('script[src*="googletagmanager.com"], script[src*="onesignal.com"]')
      .count();
    expect(afterRejectCount).toBe(0);
  });
});
