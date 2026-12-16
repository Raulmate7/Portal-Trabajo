import { test, expect } from '@playwright/test';

test.describe('Admin login y flujo 2FA en 2 pasos', () => {
  test('renderiza formulario admin sin cookie y completa paso 1 -> paso 2 TOTP determinista', async ({ page, context }) => {
    await context.clearCookies();
    await page.route('**/api/metrics/collect', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) })
    );

    await page.goto('/admin', { waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('heading', { name: 'Acceso Administrador' })).toBeVisible();
    const robotsMeta = await page.locator('meta[name="robots"]').getAttribute('content');
    expect(robotsMeta || '').toContain('noindex');

    let stepCalls = 0;
    const submittedPayloads: Array<Record<string, unknown>> = [];

    await page.route('**/api/admin/auth', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
        return;
      }
      stepCalls += 1;
      const body = JSON.parse(route.request().postData() || '{}');
      submittedPayloads.push(body);
      if (stepCalls === 1) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            requires2FA: true,
            challengeToken: 'e2e-challenge-token',
            telegramDelivered: false,
            totpAvailable: true,
            expiresInSec: 300,
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    await page.locator('input[name="password"]').fill('clave-e2e-mock-1234');
    await page.locator('button[type="submit"]').click();

    await expect(page.getByRole('heading', { name: 'Código de verificación' })).toBeVisible();
    await expect(page.getByText('Paso 2 de 2 · Verificación')).toBeVisible();

    const otpInput = page.locator('input[inputmode="numeric"]');
    await expect(otpInput).toBeVisible();

    // Valida restricción de 6 dígitos si se introduce un OTP incompleto (< 6 dígitos)
    await otpInput.fill('12');
    const isPatternInvalid = await otpInput.evaluate((el) => !(el as HTMLInputElement).checkValidity());
    expect(isPatternInvalid).toBe(true);

    // Envía OTP válido de 6 dígitos hacia challengeToken
    await otpInput.fill('654321');
    await page.locator('button[type="submit"]').click();

    await expect.poll(() => submittedPayloads.length, { timeout: 5000 }).toBe(2);
    expect(submittedPayloads[1].challengeToken).toBe('e2e-challenge-token');
    expect(submittedPayloads[1].code).toBe('654321');
  });
});
