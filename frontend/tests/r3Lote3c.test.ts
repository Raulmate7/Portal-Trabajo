import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getUtmUrl } from '../lib/affiliates';
import { generateReportToken, verifyReportToken } from '../lib/reportToken';
import { buildStructuredReportPdfBuffer } from '../lib/pdfGenerator';

function read(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

export async function runTests() {
  // 1. R3-M03-023: getUtmUrl centralizado soporta ulp= y URLs directas
  const direct = getUtmUrl('https://example.com/course?foo=1', 'udemy_react', 'sidebar');
  assert.match(direct, /utm_source=portalempleoit/);
  assert.match(direct, /utm_campaign=udemy_react/);
  assert.match(direct, /utm_content=sidebar/);
  const wrapped = getUtmUrl('https://click.example.com/?ulp=https%3A%2F%2Fwww.udemy.com%2Fcourse%2Fx%2F', 'udemy_py', 'inline');
  assert.match(decodeURIComponent(wrapped), /utm_campaign=udemy_py/);

  // 2. R3-M03-021: verifyReportToken expone expiresAt
  const exp = Date.now() + 60 * 60 * 1000;
  const tok = generateReportToken('user@example.com', 'full', 'cs_test_123', exp);
  const ver = verifyReportToken(tok);
  assert.equal(ver.valid, true);
  assert.equal(ver.expiresAt, exp);

  // 3. R3-M03-026: buildStructuredReportPdfBuffer trunca/envuelve sin fallar ante textos largos
  const pdf = buildStructuredReportPdfBuffer({
    title: 'Informe Salarial IT España 2026 con Título Extenso',
    subtitle: 'Subtítulo muy largo de prueba para verificar wrapping automático sin desbordamiento lateral en formato A4 estándar de 595 puntos.',
    licenseText: 'Licencia comercial nominativa para empresa@ejemplo.es — uso interno exclusivo y sin redistribución pública no autorizada.',
    kpis: [{ label: 'Mediana Global Anual Bruta', value: '48.500 EUR' }],
    barsSection: {
      title: 'Salarios por tecnología con nombres extensos',
      items: [{ label: 'Kubernetes / Platform Engineering / SRE', value: 55000, maxValue: 80000, formattedValue: '55.000 EUR' }],
    },
    tables: [{
      title: 'Tabla comparativa',
      headers: ['Stack Tecnológico', 'P25', 'Mediana', 'P75'],
      colWidths: [140, 125, 125, 125],
      rows: [['Platform Engineering & Kubernetes Cloud Native', '42.000 EUR', '54.000 EUR', '72.000 EUR']],
    }],
  });
  assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-');

  // 4. R3-M03-005..030 contract checks
  assert.equal(/payment_method_types:\s*\['card'\]/.test(read('app/api/checkout/renew/route.ts')), false);
  assert.match(read('app/api/checkout/renew/route.ts'), /allow_promotion_codes:\s*true/);
  assert.match(read('app/api/checkout/pack/route.ts'), /session_id=\{CHECKOUT_SESSION_ID\}/);
  assert.match(read('app/api/checkout/pack/route.ts'), /idempotencyKey/);
  assert.match(read('app/api/checkout/pack/route.ts'), /affiliate_code/);
  assert.match(read('app/api/checkout/verify/route.ts'), /expected_type/);
  assert.match(read('app/api/checkout/verify/route.ts'), /jobActive/);
  assert.match(read('app/api/checkout/report/route.ts'), /privacy_accepted !== true/);
  assert.match(read('app/api/checkout/report/route.ts'), /company_nif/);
  assert.match(read('app/api/checkout/report/download/route.ts'), /cache:report:csv:v1/);
  assert.match(read('app/api/checkout/report/verify/route.ts'), /verified\.expiresAt/);
  assert.match(read('app/api/checkout/display-sponsor/route.ts'), /\.slice\(0, 120\)/);
  assert.match(read('app/api/checkout/display-sponsor/route.ts'), /\.slice\(0, 60\)/);
  assert.match(read('app/api/ads/active-sponsors/route.ts'), /isSafePublicUrl/);
  assert.match(read('app/api/ads/active-sponsors/route.ts'), /stale-while-revalidate=300/);
  assert.match(read('app/api/checkout/newsletter/route.ts'), /status:\s*409/);
  assert.match(read('app/api/recruiter/invoice/route.ts'), /recruiter_credits/);
  assert.match(read('app/api/recruiter/credits/route.ts'), /jobsApiLimiter/);
  assert.match(read('app/api/checkout/redeem-credit/route.ts'), /requestGoogleIndexing/);
  assert.match(read('app/api/checkout/redeem-credit/route.ts'), /submitUrlsToIndexNow/);

  const wh = read('app/api/webhooks/stripe/route.ts');
  assert.match(wh, /customer\.subscription\.updated/);
  assert.match(wh, /ledger:failed_events/);
  assert.match(wh, /commission_status = 'reverted'/);
  assert.match(wh, /packAffiliateCode/);

  assert.match(read('lib/paymentsLedger.ts'), /params\.provider === 'paypal'/);
  assert.match(read('components/StickyDesktopAd.tsx'), /hasRealInventory/);
  assert.match(read('components/StickyDesktopAd.tsx'), /\/privacy/);
  assert.match(read('components/StickyMobileAd.tsx'), /\/privacy/);
  assert.equal(/Bootcamp/.test(read('components/CourseAffiliate.tsx')), false);
  assert.equal(/publicidad@portalempleoit\.com/.test(read('app/(es)/publicidad/PublicidadClient.tsx')), false);
  assert.match(read('app/(es)/precios/layout.tsx'), /PREMIUM_CANDIDATE_PLANS\.yearly/);
  assert.match(read('app/(es)/precios/layout.tsx'), /digitalShippingDetails/);
  assert.match(read('app/(es)/informe-mercado-it/page.tsx'), /resetKey=\{freeTurnstileResetKey\}/);
  assert.equal(/más de 12\.000 ofertas/.test(read('app/(es)/informe-mercado-it/page.tsx')), false);
  assert.match(read('app/(es)/publicar-oferta/PublishForm.tsx'), /company_nif: _nif/);
  assert.match(read('app/(es)/empresa-dashboard/page.tsx'), /renewingAction/);

  console.log('✅ r3Lote3c.test.ts passed');
}
