import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DISPLAY_BANNER_MONTHLY_AMOUNT_CENTS,
  PREMIUM_CANDIDATE_PLANS,
  getExpectedPremiumCandidateAmountCents,
  isValidCheckoutPaidAmount,
} from '../lib/pricingPlans';
import { mapStripeMetadataToProductLine } from '../lib/paymentsLedgerPure';
import { extractAnnualSalaryEur, FX_TO_EUR } from '../lib/salary';
import { calculateContractorVsEmployeeComparison } from '../lib/spanishTax';
import { SALARY_TECH_OPTIONS, SALARY_CITY_OPTIONS, SALARY_EXPERIENCE_OPTIONS } from '../lib/salariosOptions';
import { QUIZZES, computeWeightedQuizScore } from '../lib/test-nivel';
import { buildStructuredReportPdfBuffer, encodeWinAnsiPdfText } from '../lib/pdfGenerator';
import { getUdemyUrl } from '../lib/affiliates';
import { mapLocationToCcaa } from '../lib/ccaaPure';

test('M03 pricingPlans & paymentsLedgerPure cover display_sponsor, yearly candidate and promos', () => {
  assert.equal(DISPLAY_BANNER_MONTHLY_AMOUNT_CENTS, 7900);
  assert.equal(PREMIUM_CANDIDATE_PLANS.monthly.unitAmountCents, 499);
  assert.equal(PREMIUM_CANDIDATE_PLANS.yearly.unitAmountCents, 3990);
  assert.equal(getExpectedPremiumCandidateAmountCents('yearly'), 3990);
  assert.equal(getExpectedPremiumCandidateAmountCents('monthly'), 499);

  assert.equal(mapStripeMetadataToProductLine('display_sponsor'), 'display_sponsor');

  // Cupón de descuento (promo code validado cuando amountDiscount coincide con el recorte)
  assert.equal(
    isValidCheckoutPaidAmount({
      amountTotal: 14900,
      amountSubtotal: 19900,
      amountDiscount: 5000,
      expectedMinCents: 19900,
    }),
    true
  );
  assert.equal(
    isValidCheckoutPaidAmount({
      amountTotal: 1000,
      amountSubtotal: 19900,
      amountDiscount: 0,
      expectedMinCents: 19900,
    }),
    false
  );
});

test('M05-011 salary parser normalizes daily rate, 14 pagas, CHF and CAD', () => {
  assert.ok(FX_TO_EUR.CHF > 0.9 && FX_TO_EUR.CAD > 0.5);

  const daily = extractAnnualSalaryEur({ salary: '400€/día', salary_min: null, salary_max: null });
  assert.equal(daily, 88000);

  const fourteenPagas = extractAnnualSalaryEur({ salary: '2500€/mes en 14 pagas', salary_min: null, salary_max: null });
  assert.equal(fourteenPagas, 35000);

  const chf = extractAnnualSalaryEur({ salary: '90.000 CHF/año', salary_currency: 'CHF', salary_min: 90000, salary_max: 90000 });
  assert.equal(chf, Math.round(90000 * FX_TO_EUR.CHF));

  const cad = extractAnnualSalaryEur({ salary: '100000 CAD', salary_currency: 'CAD', salary_min: 100000, salary_max: 100000 });
  assert.equal(cad, Math.round(100000 * FX_TO_EUR.CAD));
});

test('M05-003 & M05-005 contractor comparison and pure options catalogs', () => {
  const comp = calculateContractorVsEmployeeComparison({
    employeeGrossEur: 50000,
    contractorAmount: 350,
    contractorCurrency: 'EUR',
    contractorPeriod: 'daily',
    region: 'madrid',
  });
  assert.ok(comp.contractorBillingAnnualEur > 60000);
  assert.ok(comp.employeeNetAnnualEur > 30000);
  assert.ok(comp.breakEvenBillingAnnualEur > comp.employeeGrossEur);

  assert.ok(SALARY_TECH_OPTIONS.length >= 25);
  assert.ok(SALARY_CITY_OPTIONS.length >= 12);
  assert.ok(SALARY_EXPERIENCE_OPTIONS.length >= 4);
});

test('M05-016 & M05-017 test-nivel has 12 techs x 8 weighted questions and graded scoring', () => {
  const keys = Object.keys(QUIZZES);
  assert.ok(keys.length >= 12, `Expected >=12 quizzes, got ${keys.length}`);
  for (const key of keys) {
    assert.equal(QUIZZES[key].questions.length, 8, `Quiz ${key} must have 8 questions`);
  }

  const reactQuiz = QUIZZES.react;
  const allCorrect: Record<number, number> = {};
  for (const q of reactQuiz.questions) {
    allCorrect[q.id] = q.correctAnswer;
  }
  const perfect = computeWeightedQuizScore(reactQuiz, allCorrect);
  assert.equal(perfect.percentage, 100);
  assert.equal(perfect.levelSlug, 'senior');
  assert.equal(perfect.correctCount, 8);
});

test('M03-034 & M03-042 & M05-043 pdfGenerator Euro encoding, affiliate UTM and CCAA mapping', () => {
  const encoded = encodeWinAnsiPdfText('Salario 45.000€');
  assert.ok(encoded.includes('\\200'), 'Euro symbol should encode to WinAnsi octal \\200');

  const pdfBuf = buildStructuredReportPdfBuffer({
    title: 'Informe Mercado IT España',
    subtitle: 'Plan Enterprise · Prueba regresiva',
    licenseText: 'Uso interno corporativo',
    kpis: [{ label: 'Salario mediano', value: '45.000€' }],
    barsSection: {
      title: 'Salarios por stack',
      items: [{ label: 'React', value: 42000, maxValue: 60000, formattedValue: '42.000€' }],
    },
    tables: [
      {
        title: 'Top stacks',
        headers: ['Stack', 'Mediana'],
        colWidths: [250, 265],
        rows: [['React', '42.000€']],
      },
    ],
  });
  assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pdfBuf.includes(Buffer.from('%%EOF', 'ascii')));

  const u = getUdemyUrl('https://www.udemy.com/course/react-cero-a-experto/', 'react-test', 'react-test');
  const outer = new URL(u);
  const inner = new URL(outer.searchParams.get('ulp') || '');
  assert.equal(inner.searchParams.get('utm_source'), 'portalempleoit');
  assert.equal(inner.searchParams.get('utm_medium'), 'affiliate');
  assert.equal(inner.searchParams.get('utm_campaign'), 'react-test');

  assert.equal(mapLocationToCcaa('España'), 'Nacional / Multi-sede');
  assert.equal(mapLocationToCcaa('Madrid, España'), 'Madrid');
  assert.equal(mapLocationToCcaa('100% Remoto'), 'Remoto');
});
