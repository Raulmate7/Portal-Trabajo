import { applyEcbRates, FX_TO_EUR, parseEcbRatesFromXml } from './salary';
import { cacheGetJson, cacheSetJson } from './redis';

const FX_REDIS_KEY = 'fx:ecb:v1';
const FX_TTL_SECONDS = 24 * 60 * 60;

/**
 * R3-M05-006: Fuente unificada en servidor para tipos de cambio FX del BCE cacheados en Redis (24h).
 * Actualiza FX_TO_EUR en memoria para que salary.ts y spanishTax.ts compartan las mismas tasas.
 */
export async function getServerEcbRates(): Promise<Record<string, number>> {
  try {
    const cached = await cacheGetJson<Record<string, number>>(FX_REDIS_KEY);
    if (cached && typeof cached.USD === 'number' && cached.USD > 0) {
      applyEcbRates(cached);
      return { ...FX_TO_EUR };
    }
  } catch {
    // Fallback a fetch directo / tasas estáticas
  }

  try {
    const res = await fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', {
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const xml = await res.text();
      const parsed = parseEcbRatesFromXml(xml);
      if (Object.keys(parsed).length > 0) {
        applyEcbRates(parsed);
        const snapshot = { ...FX_TO_EUR };
        await cacheSetJson(FX_REDIS_KEY, snapshot, FX_TTL_SECONDS).catch(() => {});
        return snapshot;
      }
    }
  } catch {
    // Mantener tasas estáticas si el entorno no tiene salida HTTPS
  }

  return { ...FX_TO_EUR };
}
