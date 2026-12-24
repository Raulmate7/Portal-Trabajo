import { BASE_URL } from './constants';

export interface EndpointDocItem {
  method: 'GET';
  path: string;
  sampleQuery: string;
  summary: string;
  description: string;
  params: Array<{
    name: string;
    type: string;
    enum?: string[];
    example?: string;
    desc: string;
  }>;
  responseExample: string;
}

export const PUBLIC_API_ENDPOINTS: EndpointDocItem[] = [
  {
    method: 'GET',
    path: '/api/salarios',
    sampleQuery: '?tech=python&location=madrid&experience=senior',
    summary: 'Estadísticas salariales IT por tecnología, ubicación y experiencia',
    description:
      'Devuelve estadísticas salariales en EUR brutos anuales (media, mediana, percentiles P25 y P75) filtradas por tecnología, ubicación y experiencia. Soporta summary=all y format=csv.',
    params: [
      { name: 'tech', type: 'string', example: 'python', desc: 'Tecnología o stack (ej. python, react, aws, node).' },
      { name: 'location', type: 'string', example: 'madrid', desc: 'Ciudad o modalidad (ej. madrid, barcelona, remoto). Acepta alias ?city=.' },
      { name: 'city', type: 'string', example: 'madrid', desc: 'Alias retrocompatible de location.' },
      { name: 'experience', type: 'string', enum: ['junior', 'mid', 'senior'], example: 'senior', desc: 'Nivel de experiencia opcional (junior, mid o senior).' },
      { name: 'summary', type: 'string', enum: ['all'], example: 'all', desc: 'Si es all, devuelve resumen agregado de todas las tecnologías.' },
      { name: 'format', type: 'string', enum: ['json', 'csv'], example: 'json', desc: 'Formato de salida (JSON por defecto o CSV descargable).' },
    ],
    responseExample: `{
  "count": 84,
  "average": 54200,
  "median": 52000,
  "min": 36000,
  "max": 85000,
  "p25": 45000,
  "p75": 62000
}`,
  },
  {
    method: 'GET',
    path: '/api/widget/vacantes-count',
    sampleQuery: '?tech=python',
    summary: 'Conteo de vacantes activas globales o por tecnología',
    description:
      'Devuelve el número actualizado de vacantes IT activas en las 5 tecnologías principales o el detalle agregado de una tecnología concreta mediante ?tech=.',
    params: [
      { name: 'tech', type: 'string', example: 'python', desc: 'Opcional. Slug de tecnología permitida para devolver conteo y salario medio.' },
    ],
    responseExample: `{
  "python": 312,
  "react": 248,
  "nodejs": 185,
  "java": 420,
  "devops": 194
}`,
  },
  {
    method: 'GET',
    path: '/api/stats/ccaa',
    sampleQuery: '?tech=python',
    summary: 'Ofertas activas y salario medio anual por Comunidad Autónoma',
    description:
      'Devuelve la distribución territorial de vacantes activas en España con salario medio, mediana, porcentaje remoto y total agregado (sin clases de estilo en JSON).',
    params: [
      { name: 'tech', type: 'string', example: 'python', desc: 'Opcional. Filtra la distribución territorial por tecnología permitida.' },
    ],
    responseExample: `{
  "updatedAt": "2026-12-24T10:00:00.000Z",
  "totalActiveJobs": 1136,
  "tech": "python",
  "stats": [
    {
      "name": "Madrid",
      "code": "MD",
      "count": 420,
      "averageSalary": 46500,
      "medianSalary": 45000,
      "remotePct": 28
    }
  ],
  "regions": [
    {
      "name": "Madrid",
      "code": "MD",
      "activeJobs": 420,
      "averageAnnualSalaryEur": 46500
    }
  ]
}`,
  },
  {
    method: 'GET',
    path: '/api/widget',
    sampleQuery: '?tech=python&city=madrid&theme=light&format=json',
    summary: 'Widget embebible HTML (iframe) o JSON con últimas vacantes activas',
    description:
      'Sirve un widget HTML autosuficiente para iframe (por defecto) o un JSON estructurado con las últimas ofertas activas moderadas.',
    params: [
      { name: 'tech', type: 'string', example: 'python', desc: 'Slug de tecnología permitida o "all".' },
      { name: 'city', type: 'string', example: 'madrid', desc: 'Slug de ciudad permitida o "all".' },
      { name: 'theme', type: 'light | dark', enum: ['light', 'dark'], example: 'light', desc: 'Tema visual del iframe.' },
      { name: 'mode', type: 'full | compact', enum: ['full', 'compact'], example: 'full', desc: 'Altura completa (5 vacantes) o compacta (2 vacantes).' },
      { name: 'format', type: 'html | json', enum: ['html', 'json'], example: 'json', desc: 'Documento HTML seguro o payload JSON.' },
    ],
    responseExample: `{
  "tech": "python",
  "techLabel": "Python",
  "city": "madrid",
  "cityLabel": "Madrid",
  "count": 124,
  "jobs": [
    {
      "id": 9123,
      "slug": "senior-python-engineer-madrid-9123",
      "title": "Senior Python Engineer",
      "company": "Empresa IT",
      "location": "Madrid",
      "salaryText": "55.000€",
      "isRemote": false,
      "url": "https://portalempleoit.com/job/senior-python-engineer-madrid-9123?utm_source=widget&utm_medium=iframe"
    }
  ]
}`,
  },
  {
    method: 'GET',
    path: '/api/widget/badge.svg',
    sampleQuery: '?tech=python',
    summary: 'Badge SVG embebible con conteo de vacantes activas por tecnología',
    description:
      'Devuelve un badge SVG cacheado con Sandbox CSP y nosniff para READMEs de GitHub o blogs técnicos.',
    params: [
      { name: 'tech', type: 'string', example: 'python', desc: 'Slug de tecnología permitida (fallback: python).' },
    ],
    responseExample: '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Empleo Python: 312 ofertas">...</svg>',
  },
  {
    method: 'GET',
    path: '/api/og/salarios',
    sampleQuery: '?tech=python&location=madrid&experience=senior',
    summary: 'Imagen Open Graph PNG dinámica para resultados salariales',
    description:
      'Genera una tarjeta PNG 1200x630 cacheada con estadísticas salariales reales para compartir en redes sociales.',
    params: [
      { name: 'tech', type: 'string', example: 'python', desc: 'Slug de tecnología permitida.' },
      { name: 'location', type: 'string', example: 'madrid', desc: 'Slug de ciudad o modalidad permitida.' },
      { name: 'experience', type: 'string', enum: ['junior', 'mid', 'senior'], example: 'senior', desc: 'Nivel de experiencia.' },
    ],
    responseExample: 'image/png (1200x630)',
  },
];

export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Portal Trabajo IT — Public Data API',
      version: '1.2.0',
      description:
        'Endpoints públicos de solo lectura con estadísticas salariales, distribución por CCAA, badges SVG, OG y widgets embebibles del mercado IT en España.',
      contact: {
        name: 'Portal Trabajo IT',
        url: `${BASE_URL}/api-docs`,
      },
    },
    servers: [
      {
        url: BASE_URL,
        description: 'Producción',
      },
    ],
    paths: Object.fromEntries(
      PUBLIC_API_ENDPOINTS.map((ep) => [
        ep.path,
        {
          get: {
            summary: ep.summary,
            description: ep.description,
            parameters: ep.params.map((p) => ({
              name: p.name,
              in: 'query',
              description: p.desc,
              schema: {
                type: 'string',
                ...(p.enum ? { enum: p.enum } : {}),
              },
              ...(p.example ? { example: p.example } : {}),
            })),
            responses: {
              '200': {
                description:
                  ep.path.endsWith('.svg')
                    ? 'Badge SVG sandboxed'
                    : ep.path.includes('/og/')
                    ? 'Imagen PNG 1200x630'
                    : 'Respuesta exitosa',
                headers: {
                  'X-Cache': {
                    description: 'Estado de caché Redis (HIT o MISS)',
                    schema: { type: 'string', enum: ['HIT', 'MISS'] },
                  },
                },
                ...(ep.path === '/api/stats/ccaa'
                  ? {
                      content: {
                        'application/json': {
                          schema: {
                            type: 'object',
                            required: ['updatedAt', 'totalActiveJobs', 'stats', 'regions'],
                            properties: {
                              updatedAt: { type: 'string', format: 'date-time' },
                              totalActiveJobs: { type: 'integer' },
                              tech: { type: ['string', 'null'] },
                              stats: {
                                type: 'array',
                                items: {
                                  type: 'object',
                                  required: ['name', 'code', 'count', 'averageSalary', 'medianSalary', 'remotePct'],
                                  properties: {
                                    name: { type: 'string' },
                                    code: { type: 'string' },
                                    count: { type: 'integer' },
                                    averageSalary: { type: ['integer', 'null'] },
                                    medianSalary: { type: ['integer', 'null'] },
                                    remotePct: { type: 'integer' },
                                  },
                                },
                              },
                              regions: {
                                type: 'array',
                                items: {
                                  type: 'object',
                                  required: ['name', 'code', 'activeJobs', 'averageAnnualSalaryEur'],
                                  properties: {
                                    name: { type: 'string' },
                                    code: { type: 'string' },
                                    activeJobs: { type: 'integer' },
                                    averageAnnualSalaryEur: { type: ['integer', 'null'] },
                                  },
                                },
                              },
                            },
                          },
                        },
                      },
                    }
                  : {}),
              },
              '429': {
                description: 'Límite de peticiones excedido',
              },
            },
          },
        },
      ])
    ),
  };
}
