/**
 * Helpers centralizados para construcción segura de enlaces de afiliados.
 * Evitan placeholders rotos (404) haciendo fallback a URLs oficiales válidas
 * cuando los IDs opcionales no están configurados en el entorno.
 */

const DEFAULT_UDEMY_TRACK_URL = 'https://trk.udemy.com/9VMAEj';
const DEFAULT_COURSERA_FALLBACK = 'https://www.coursera.org/professional-certificates';
const DEFAULT_LINKEDIN_LEARNING_FALLBACK = 'https://www.linkedin.com/learning/';
const DEFAULT_DOMESTIKA_FALLBACK = 'https://www.domestika.org/es/courses/area/26-diseno-web-y-apps';
const DEFAULT_AMAZON_TAG = 'portalit0e-21';

function isValidAffiliateId(value: string | undefined): value is string {
  const trimmed = (value || '').trim();
  return Boolean(trimmed) && !trimmed.startsWith('TU_');
}

export function getUdemyUrl(
  courseOrSearchUrl: string,
  subid?: string,
  utmCampaign?: string
): string {
  const configuredBase = (process.env.NEXT_PUBLIC_UDEMY_AFFILIATE_URL || '').trim();
  const baseUrl = configuredBase || DEFAULT_UDEMY_TRACK_URL;

  // M03-042: Inyectar parámetros UTM en la URL de destino final cuando se especifica campaña
  let targetUrl = courseOrSearchUrl;
  if (utmCampaign) {
    try {
      const dest = new URL(courseOrSearchUrl);
      if (!dest.searchParams.has('utm_source')) {
        dest.searchParams.set('utm_source', 'portalempleoit');
        dest.searchParams.set('utm_medium', 'affiliate');
        dest.searchParams.set('utm_campaign', utmCampaign);
      }
      targetUrl = dest.toString();
    } catch {}
  }

  try {
    const parsed = new URL(baseUrl);
    if (subid) {
      parsed.searchParams.set('subId1', subid);
    }
    parsed.searchParams.set('ulp', targetUrl);
    return parsed.toString();
  } catch {
    return targetUrl;
  }
}

export function getCourseraUrl(subid?: string): string {
  const affiliateId = process.env.NEXT_PUBLIC_COURSERA_AFFILIATE_ID;
  const campaignId = (process.env.NEXT_PUBLIC_COURSERA_IMPACT_CAMPAIGN || '').trim();
  const programId = (process.env.NEXT_PUBLIC_COURSERA_IMPACT_PROGRAM || '').trim();
  if (!isValidAffiliateId(affiliateId) || !/^\d+$/.test(campaignId) || !/^\d+$/.test(programId)) {
    return DEFAULT_COURSERA_FALLBACK;
  }

  const base = `https://coursera.pxf.io/c/${encodeURIComponent(affiliateId.trim())}/${campaignId}/${programId}`;
  return subid ? `${base}?subid=${encodeURIComponent(subid)}` : base;
}

export function getLinkedinLearningUrl(subid?: string): string {
  const affiliateId = process.env.NEXT_PUBLIC_LINKEDIN_AFFILIATE_ID;
  const campaignId = (process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_CAMPAIGN || '').trim();
  const programId = (process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_PROGRAM || '').trim();
  if (!isValidAffiliateId(affiliateId) || !/^\d+$/.test(campaignId) || !/^\d+$/.test(programId)) {
    return DEFAULT_LINKEDIN_LEARNING_FALLBACK;
  }

  const base = `https://linkedin-learning.pxf.io/c/${encodeURIComponent(affiliateId.trim())}/${campaignId}/${programId}`;
  return subid ? `${base}?subid=${encodeURIComponent(subid)}` : base;
}

export function getDomestikaUrl(subid?: string): string {
  const configuredUrl = (process.env.NEXT_PUBLIC_DOMESTIKA_AFFILIATE_URL || '').trim();
  if (!configuredUrl) {
    return DEFAULT_DOMESTIKA_FALLBACK;
  }

  try {
    const parsed = new URL(configuredUrl);
    if (parsed.protocol !== 'https:') {
      return DEFAULT_DOMESTIKA_FALLBACK;
    }
    if (subid) {
      parsed.searchParams.set('subid', subid);
    }
    return parsed.toString();
  } catch {
    return DEFAULT_DOMESTIKA_FALLBACK;
  }
}

export function getAmazonBookUrl(asin: string): string {
  const cleanAsin = asin.trim();
  const envTag = process.env.NEXT_PUBLIC_AMAZON_TAG;
  const tag = isValidAffiliateId(envTag) ? envTag.trim() : DEFAULT_AMAZON_TAG;
  return `https://www.amazon.es/dp/${encodeURIComponent(cleanAsin)}?tag=${encodeURIComponent(tag)}`;
}
