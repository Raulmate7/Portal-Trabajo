import type { MetadataRoute } from 'next';
import { BASE_URL } from '@/lib/constants';

const DISALLOW_PRIVATE_ROUTES = [
  '/api/',
  '/admin',
  '/login',
  '/registro',
  '/recuperar-password',
  '/gracias',
  '/darse-de-baja',
  '/perfil',
  '/ofertas-guardadas',
  '/mi-perfil',
  '/empresa-dashboard',
  '/afiliados-empresa',
  '/offline',
  '/redirect/',
  '/ref/',
  '/cdn-cgi/',
];

// Bloqueo estricto de facetas, ordenación y parámetros de tracking (permite ?page= exclusivamente)
const DISALLOW_FACET_PARAMS = [
  '/*?q=',
  '/*?*q=',
  '/*?modality=',
  '/*?*modality=',
  '/*?min_salary=',
  '/*?*min_salary=',
  '/*?max_salary=',
  '/*?*max_salary=',
  '/*?experience=',
  '/*?*experience=',
  '/*?date_range=',
  '/*?*date_range=',
  '/*?sort=',
  '/*?*sort=',
  '/*?order=',
  '/*?*order=',
  '/*?with_salary=',
  '/*?*with_salary=',
  '/*?location=',
  '/*?*location=',
  '/*?ubicacion=',
  '/*?*ubicacion=',
  '/*?scope=',
  '/*?*scope=',
  '/*?lang=',
  '/*?*lang=',
  '/*?utm_',
  '/*?*utm_',
  '/*?fbclid=',
  '/*?*fbclid=',
  '/*?gclid=',
  '/*?*gclid=',
];

const ALLOW_PUBLIC_ASSETS = [
  '/',
  '/_next/static/',
  '/_next/image',
  '/api/company-logo',
];

export default function robots(): MetadataRoute.Robots {
  const isStaging =
    !BASE_URL.includes('portalempleoit.com') &&
    !BASE_URL.includes('localhost') &&
    !BASE_URL.includes('127.0.0.1');

  if (isStaging) {
    return {
      rules: [{ userAgent: '*', disallow: '/' }],
    };
  }

  return {
    rules: [
      {
        userAgent: '*',
        allow: ALLOW_PUBLIC_ASSETS,
        disallow: [...DISALLOW_PRIVATE_ROUTES, ...DISALLOW_FACET_PARAMS],
      },
      {
        // Bots de búsqueda con IA: alineados con llms.txt y reglas de facetas (RFC 9309 / SEO-030)
        userAgent: ['OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'ClaudeBot', 'Google-Extended'],
        allow: [
          '/',
          '/en',
          '/ca/',
          '/eu/',
          '/salarios',
          '/tendencias',
          '/informe-mercado-it',
          '/noticias',
          '/blog',
          '/empresas',
          '/empresas-remotas',
          '/ranking-empresas-it',
          '/trabajos',
          '/trabajo-',
          '/trabajo-freelance-it',
          '/practicas-informatica',
          '/trabajo-media-jornada-it',
          '/empleo-tech',
          '/empleadores',
          '/alertas-mercado',
          '/eventos-it',
          '/newsletter',
          '/faq',
          '/sitemap-news.xml',
          '/job',
          '/glosario',
          '/entrevistas',
          '/comparar',
          '/convertirse-en',
          '/certificaciones',
          '/cuanto-gana-un-',
          '/primer-empleo-it',
          '/recursos',
          '/llms.txt',
          '/llms-full.txt',
          '/_next/static/',
          '/_next/image',
          '/api/company-logo',
        ],
        disallow: [...DISALLOW_PRIVATE_ROUTES, ...DISALLOW_FACET_PARAMS],
      },
    ],
    sitemap: [`${BASE_URL}/sitemap.xml`],
  };
}
