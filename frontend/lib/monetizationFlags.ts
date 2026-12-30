/**
 * Feature flags centralizados para la estrategia de monetización escalonada (Fase 7).
 * Ningún canal no aprobado (p. ej. backfill externo) se activa por defecto.
 */
export interface MonetizationFlags {
  featuredJobsEnabled: boolean;
  nativeSponsorsEnabled: boolean;
  affiliatesEnabled: boolean;
  backfillEnabled: boolean;
  displayAdsEnabled: boolean;
}

export function getMonetizationFlags(): MonetizationFlags {
  return {
    featuredJobsEnabled: process.env.NEXT_PUBLIC_MONETIZE_FEATURED !== 'false',
    nativeSponsorsEnabled: process.env.NEXT_PUBLIC_MONETIZE_SPONSORS !== 'false',
    affiliatesEnabled: process.env.NEXT_PUBLIC_MONETIZE_AFFILIATES !== 'false',
    backfillEnabled: process.env.ENABLE_BACKFILL_FEEDS === 'true',
    displayAdsEnabled: Boolean(process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID) && process.env.NEXT_PUBLIC_MONETIZE_DISPLAY !== 'false',
  };
}

const DISPLAY_ALLOWED_PREFIXES = [
  '/blog/',
  '/noticias/',
  '/salarios',
  '/calculadora-sueldo-neto',
  '/comparador-nomina-freelance',
  '/observatorio-transparencia-salarial',
  '/mapa-empleo',
  '/informe-mercado-it',
  '/metodologia',
];

/**
 * Permite anuncios display únicamente en páginas editoriales, calculadoras o guías
 * con contenido original sustancial (nunca en la home ni en fichas finas).
 */
export function isDisplayAdsAllowedOnPath(pathname: string | null | undefined): boolean {
  const p = (pathname || '/').trim().toLowerCase();
  if (!p || p === '/' || p === '/en') return false;
  if (p.startsWith('/job/') || p.startsWith('/contacto') || p.startsWith('/alertas') || p.startsWith('/publicar-oferta')) {
    return false;
  }
  return DISPLAY_ALLOWED_PREFIXES.some((prefix) => p === prefix || p.startsWith(prefix));
}
