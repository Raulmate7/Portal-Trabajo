export interface SalaryInput {
  salary?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
}

export const FX_TO_EUR: Record<string, number> = {
  USD: 0.92,
  GBP: 1.17,
  CHF: 1.06,
  CAD: 0.68,
  EUR: 1.0,
};

let lastEcbRefreshMs = 0;

/**
 * M05-011: Refresco diario no bloqueante desde el feed oficial ECB (eurofxref-daily.xml)
 * manteniendo constantes seguras ante fallos de red o modo cliente.
 */
export async function refreshEcbRatesIfStale(): Promise<void> {
  if (typeof window !== 'undefined') return;
  const now = Date.now();
  if (now - lastEcbRefreshMs < 24 * 60 * 60 * 1000) return;
  lastEcbRefreshMs = now;
  try {
    const res = await fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return;
    const xml = await res.text();
    for (const code of ['USD', 'GBP', 'CHF', 'CAD'] as const) {
      const m = xml.match(new RegExp(`currency=['"]${code}['"]\\s+rate=['"]([0-9.]+)['"]`));
      if (m) {
        const eurToForeign = parseFloat(m[1]);
        if (Number.isFinite(eurToForeign) && eurToForeign > 0) {
          FX_TO_EUR[code] = Number((1 / eurToForeign).toFixed(4));
        }
      }
    }
  } catch {
    // Mantiene tasas base estáticas si el entorno no tiene salida HTTPS
  }
}

export function convertToEur(amount: number, currency?: string | null): number {
  const code = (currency || 'EUR').trim().toUpperCase();
  const rate = FX_TO_EUR[code] ?? 1.0;
  return Math.round(amount * rate);
}

function detectCurrencyMultiplier(raw: string): { multiplier: number; converted: boolean } {
  const lower = raw.toLowerCase();
  if (/\bchf\b|\bsfr\b|francos?\s+suizos?/.test(lower)) {
    return { multiplier: FX_TO_EUR.CHF, converted: true };
  }
  if (/\bcad\b|c\$|\$ca\b|dólar(?:es)?\s+canadienses?/.test(lower)) {
    return { multiplier: FX_TO_EUR.CAD, converted: true };
  }
  if (lower.includes('$') || lower.includes('usd') || lower.includes('dollar') || lower.includes('dólar') || lower.includes('dolar')) {
    return { multiplier: FX_TO_EUR.USD, converted: true };
  }
  if (lower.includes('£') || lower.includes('gbp') || lower.includes('pound') || lower.includes('libra')) {
    return { multiplier: FX_TO_EUR.GBP, converted: true };
  }
  return { multiplier: 1.0, converted: false };
}

/**
 * Extrae una única estimación salarial anual en EUR a partir de columnas estructuradas o texto libre (CAT-003 / M05-011).
 * Soporta k/mil, 14 pagas, diario (*220), mensual (*12), horario (*1760) y conversión USD/GBP/CHF/CAD -> EUR.
 */
export function extractAnnualSalaryEur(
  job: SalaryInput,
  bounds: { minEur?: number; maxEur?: number } = {}
): number | null {
  const minEur = bounds.minEur ?? 12000;
  const maxEur = bounds.maxEur ?? 150000;

  const minRaw = job.salary_min !== null && job.salary_min !== undefined ? Number(job.salary_min) : NaN;
  const maxRaw = job.salary_max !== null && job.salary_max !== undefined ? Number(job.salary_max) : NaN;

  let val = 0;
  if ((!Number.isNaN(minRaw) && minRaw > 0) || (!Number.isNaN(maxRaw) && maxRaw > 0)) {
    const currUpper = (job.salary_currency || '').trim().toUpperCase();
    const rate =
      currUpper && FX_TO_EUR[currUpper] !== undefined
        ? FX_TO_EUR[currUpper]
        : job.salary
        ? detectCurrencyMultiplier(job.salary).multiplier
        : 1.0;
    if (!Number.isNaN(minRaw) && minRaw > 0 && !Number.isNaN(maxRaw) && maxRaw > 0) {
      val = ((minRaw + maxRaw) / 2) * rate;
    } else if (!Number.isNaN(minRaw) && minRaw > 0) {
      val = minRaw * rate;
    } else {
      val = maxRaw * rate;
    }
  } else {
    const raw = (job.salary || '').trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();
    const { multiplier: fxRate } = detectCurrencyMultiplier(raw);

    let normalized = lower.replace(/(\d+)[.,](\d{1,2})\s*k\b/g, (_: string, a: string, b: string) =>
      String(Math.round(parseFloat(`${a}.${b}`) * 1000))
    );
    normalized = normalized.replace(/(\d+)\s*k\b/g, '$1000');
    normalized = normalized.replace(/\b(?:12|14|15)\s*pagas\b/g, '');
    normalized = normalized.replace(/(?<=\d)[.,]\d{2}(?!\d)/g, '');
    normalized = normalized.replace(/(?<=\d)[.,](?=\d{3}\b)/g, '');

    const numbers = normalized.match(/\d+/g);
    if (!numbers || numbers.length === 0) return null;

    const parsedNums = numbers.map((n) => parseInt(n, 10)).filter((n) => !Number.isNaN(n) && n > 0);
    if (parsedNums.length === 0) return null;

    val = parsedNums.length >= 2 ? (parsedNums[0] + parsedNums[1]) / 2 : parsedNums[0];

    const isHourly = /(\/h\b|por hora|per hour|hourly|\/hora)/.test(lower);
    const isDaily = !isHourly && /(\/d\b|\/día|\/dia|per day|daily|al día|al dia)/.test(lower);
    const has14Pagas = !isHourly && !isDaily && /\b14\s*pagas\b/.test(lower);
    const isMonthly = !isHourly && !isDaily && (/(mes|mensual|month|monthly|\/m\b)/.test(lower) || has14Pagas || (val > 0 && val < 6000));

    if (isHourly) {
      val *= 1760;
    } else if (isDaily) {
      val *= 220;
    } else if (isMonthly) {
      val *= has14Pagas && val >= 1000 && val <= 6000 ? 14 : 12;
    }

    val *= fxRate;
  }

  if (val < minEur || val > maxEur) return null;
  return Math.round(val);
}

function convertRawSalaryToEur(raw: string): string | null {
  const lower = raw.toLowerCase();
  const isUsd = lower.includes('$') || lower.includes('usd') || lower.includes('dollar') || lower.includes('dólar');
  const isGbp = lower.includes('£') || lower.includes('gbp') || lower.includes('pound') || lower.includes('libra');

  if (!isUsd && !isGbp) return null;

  const rate = isUsd ? FX_TO_EUR.USD : FX_TO_EUR.GBP;
  const matches = raw.match(/\d+(?:[.,]\d{1,3})*(?:\s*k)?/gi);
  if (!matches || matches.length === 0) return null;

  const values: number[] = [];
  for (const m of matches) {
    const clean = m.toLowerCase().replace(/\s+/g, '');
    const hasK = clean.endsWith('k');
    const numStr = clean.replace(/k$/, '').replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.');
    const num = parseFloat(numStr);
    if (!isNaN(num) && num > 0) {
      values.push(hasK ? num * 1000 : num);
    }
  }

  if (values.length === 0) return null;

  const isHourly = lower.includes('/h') || lower.includes('hour') || lower.includes('hora');
  const multiplier = isHourly ? 1760 : 1;

  const minVal = Math.round((Math.min(...values) * multiplier * rate) / 1000);
  const maxVal = Math.round((Math.max(...values) * multiplier * rate) / 1000);

  if (minVal <= 0) return null;
  if (values.length >= 2 && maxVal > minVal) {
    return `~${minVal}k–${maxVal}k €`;
  }
  return `~${minVal}k €`;
}

/**
 * Formatea el salario de una oferta priorizando siempre mostrarlo en euros (€) con conversión de divisas (CAT-003).
 */
export function formatSalaryEur(
  job: SalaryInput,
  options: { isEnglish?: boolean; includePeriod?: boolean } = {}
): { text: string; isKnown: boolean } {
  const { isEnglish = false, includePeriod = false } = options;
  const fallback = isEnglish ? 'Negotiable' : 'Consultar';
  const periodSuffix = includePeriod ? (isEnglish ? '/yr' : '/año') : '';

  const minRaw = job.salary_min ? Number(job.salary_min) : 0;
  const maxRaw = job.salary_max ? Number(job.salary_max) : 0;
  const currUpper = (job.salary_currency || '').trim().toUpperCase();
  const inferred = job.salary ? detectCurrencyMultiplier(job.salary) : { multiplier: 1.0, converted: false };
  const fxRate = currUpper && FX_TO_EUR[currUpper] !== undefined ? FX_TO_EUR[currUpper] : inferred.multiplier;
  const approxPrefix = fxRate !== 1.0 ? '~' : '';

  const minNum = minRaw > 0 ? Math.round(minRaw * fxRate) : 0;
  const maxNum = maxRaw > 0 ? Math.round(maxRaw * fxRate) : 0;

  if (minNum > 0 && maxNum > 0) {
    const minK = Math.round(minNum / 1000);
    const maxK = Math.round(maxNum / 1000);
    if (minK === maxK) {
      return { text: `${approxPrefix}${minK}k €${periodSuffix}`, isKnown: true };
    }
    return { text: `${approxPrefix}${minK}k–${maxK}k €${periodSuffix}`, isKnown: true };
  }
  if (minNum > 0) {
    const minK = Math.round(minNum / 1000);
    return {
      text: isEnglish ? `From ${approxPrefix}${minK}k €${periodSuffix}` : `Desde ${approxPrefix}${minK}k €${periodSuffix}`,
      isKnown: true,
    };
  }
  if (maxNum > 0) {
    const maxK = Math.round(maxNum / 1000);
    return {
      text: isEnglish ? `Up to ${approxPrefix}${maxK}k €${periodSuffix}` : `Hasta ${approxPrefix}${maxK}k €${periodSuffix}`,
      isKnown: true,
    };
  }

  const raw = (job.salary || '').trim();
  if (!raw || ['consultar', 'negotiable', 'ver salario', 'sin especificar'].includes(raw.toLowerCase())) {
    return { text: fallback, isKnown: false };
  }

  // Si viene en USD o GBP, convertir a EUR
  const converted = convertRawSalaryToEur(raw);
  if (converted) {
    return { text: `${converted}${periodSuffix}`, isKnown: true };
  }

  return { text: raw, isKnown: true };
}

export interface SalaryStatsSummary {
  count: number;
  average: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  p25: number | null;
  p75: number | null;
}

/**
 * Calcula promedio, mediana y percentiles salariales en EUR reutilizando extractAnnualSalaryEur.
 */
export function computeSalaryStatsSummary(
  rows: SalaryInput[],
  bounds: { minEur?: number; maxEur?: number } = { minEur: 12000, maxEur: 180000 }
): SalaryStatsSummary {
  const salaries: number[] = [];
  for (const row of rows) {
    const val = extractAnnualSalaryEur(row, bounds);
    if (val !== null) salaries.push(val);
  }
  if (salaries.length === 0) {
    return { count: 0, average: null, median: null, min: null, max: null, p25: null, p75: null };
  }
  salaries.sort((a, b) => a - b);
  const average = Math.round(salaries.reduce((a, b) => a + b, 0) / salaries.length);
  return {
    count: salaries.length,
    average,
    median: salaries[Math.floor(salaries.length / 2)],
    min: salaries[0],
    max: salaries[salaries.length - 1],
    p25: salaries[Math.floor(salaries.length * 0.25)],
    p75: salaries[Math.floor(salaries.length * 0.75)],
  };
}
