import { test, expect } from '@playwright/test';

test.describe('Home, búsqueda y filtros', () => {
  test('renderiza el portal sin errores de consola/hidratación y sincroniza ?q= en búsqueda', async ({ page }) => {
    const pageErrors: string[] = [];
    const hydrationErrors: string[] = [];

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (/hydration|did not match|minified react error/i.test(text)) {
          hydrationErrors.push(text);
        }
      }
    });

    await page.route('**/api/metrics/collect', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) })
    );

    const response = await page.goto('/', { waitUntil: 'networkidle' });
    expect(response?.status()).toBe(200);
    await expect(page.locator('h1').first()).toBeVisible();

    const rejectBanner = page.getByRole('button', { name: /Rechazar no esenciales/i });
    if (await rejectBanner.isVisible().catch(() => false)) {
      await rejectBanner.click();
    }

    const techInput = page.locator('#search-tech-input');
    await expect(techInput).toBeVisible();
    await techInput.fill('React');
    await expect(page).toHaveURL(/q=React/, { timeout: 15_000 });
    await techInput.press('Escape');

    const remoteFilterBtn = page.getByRole('search').getByRole('button', { name: 'Remoto', exact: true });
    await remoteFilterBtn.click();
    await expect(remoteFilterBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/modality=remoto/, { timeout: 15_000 });

    expect(pageErrors, `Errores JS no capturados: ${pageErrors.join(' | ')}`).toEqual([]);
    expect(hydrationErrors, `Errores de hidratación: ${hydrationErrors.join(' | ')}`).toEqual([]);
  });
});
