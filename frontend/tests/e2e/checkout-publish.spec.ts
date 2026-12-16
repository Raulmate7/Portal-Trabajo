import { test, expect } from '@playwright/test';

test.describe('Precios B2B y formulario publicar oferta', () => {
  test('muestra planes, packs B2B, vista previa en vivo y validación de privacidad', async ({ page }) => {
    await page.route('**/api/metrics/collect', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) })
    );

    const pricesResp = await page.goto('/precios', { waitUntil: 'domcontentloaded' });
    expect(pricesResp?.status()).toBe(200);
    await expect(page.locator('#packs-b2b')).toBeVisible();
    await expect(page.locator('#candidato-premium')).toBeVisible();

    const publishResp = await page.goto('/publicar-oferta', { waitUntil: 'networkidle' });
    expect(publishResp?.status()).toBe(200);

    // Selecciona plan destacado para habilitar la vista previa comparativa (M03-022)
    await page.getByRole('button', { name: /Destacado Pro/i }).click();

    await page.getByLabel('Título del puesto').fill('Staff Backend Rust Engineer');
    await page.getByLabel('Nombre de la empresa').fill('Acme Tech Spain');

    // Verifica que la vista previa en vivo refleje los valores del formulario (M03-022)
    await expect(page.getByText('Así verán tu vacante')).toBeVisible();
    await expect(page.getByText('Staff Backend Rust Engineer').first()).toBeVisible();
    await expect(page.getByText('Acme Tech Spain').first()).toBeVisible();

    const compareBtn = page.getByRole('button', { name: /Comparar con Básica|Ver con plan/i });
    await expect(compareBtn).toBeVisible();
    await compareBtn.click();

    // Completa campos mínimos sin aceptar privacidad y comprueba restricción cliente
    await page.getByLabel('Ubicación').fill('Madrid / Remoto');
    await page.getByLabel('URL de candidatura').fill('https://acme.example.com/careers/rust');
    await page.getByLabel('Email de contacto').fill('talent@acme.example.com');
    await page
      .getByLabel('Descripción del puesto')
      .fill('Vacante remota de arquitectura backend en Rust y Kubernetes con contrato indefinido.');

    const privacyCheckbox = page.locator('#privacy-accepted-job');
    const isPrivacyValidBeforeCheck = await privacyCheckbox.evaluate((el) =>
      (el as HTMLInputElement).checkValidity()
    );
    expect(isPrivacyValidBeforeCheck).toBe(false);
  });
});
