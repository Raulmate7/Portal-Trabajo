import { NextResponse } from 'next/server';
import { BASE_URL } from '@/lib/constants';

export const revalidate = 86400;

export async function GET() {
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'Portal Trabajo IT — Public Data API',
      version: '1.1.0',
      description:
        'Endpoints públicos de solo lectura con estadísticas salariales, distribución por CCAA y widgets embebibles del mercado IT en España.',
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
    paths: {
      '/api/salarios': {
        get: {
          summary: 'Estadísticas salariales IT por tecnología, ubicación y experiencia',
          parameters: [
            { name: 'tech', in: 'query', schema: { type: 'string' }, example: 'python' },
            {
              name: 'location',
              in: 'query',
              description: 'Ubicación o ciudad (alias compatible: city)',
              schema: { type: 'string' },
              example: 'madrid',
            },
            {
              name: 'city',
              in: 'query',
              description: 'Alias retrocompatible de location',
              schema: { type: 'string' },
              example: 'madrid',
            },
            { name: 'experience', in: 'query', schema: { type: 'string' }, example: 'senior' },
          ],
          responses: {
            '200': {
              description: 'Estadísticas salariales calculadas en EUR brutos anuales',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      count: { type: 'integer' },
                      average: { type: ['number', 'null'] },
                      median: { type: ['number', 'null'] },
                      min: { type: ['number', 'null'] },
                      max: { type: ['number', 'null'] },
                      p25: { type: ['number', 'null'] },
                      p75: { type: ['number', 'null'] },
                    },
                  },
                },
              },
            },
            '429': { description: 'Límite de peticiones excedido' },
          },
        },
      },
      '/api/widget/vacantes-count': {
        get: {
          summary: 'Conteo de vacantes activas en las principales tecnologías',
          responses: {
            '200': {
              description: 'Totales agregados por stack principal',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      python: { type: 'integer' },
                      react: { type: 'integer' },
                      nodejs: { type: 'integer' },
                      java: { type: 'integer' },
                      devops: { type: 'integer' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/stats/ccaa': {
        get: {
          summary: 'Ofertas activas y salario medio anual por Comunidad Autónoma',
          responses: {
            '200': {
              description: 'Resumen por CCAA',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      updatedAt: { type: 'string', format: 'date-time' },
                      totalActiveJobs: { type: 'integer' },
                      regions: {
                        type: 'array',
                        items: {
                          type: 'object',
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
            },
          },
        },
      },
      '/api/widget': {
        get: {
          summary: 'Widget embebible HTML (iframe) o JSON con últimas vacantes activas',
          parameters: [
            { name: 'tech', in: 'query', schema: { type: 'string' }, example: 'python' },
            { name: 'city', in: 'query', schema: { type: 'string' }, example: 'madrid' },
            { name: 'theme', in: 'query', schema: { type: 'string', enum: ['light', 'dark'] } },
            { name: 'mode', in: 'query', schema: { type: 'string', enum: ['full', 'compact'] } },
            { name: 'format', in: 'query', schema: { type: 'string', enum: ['html', 'json'] } },
          ],
          responses: {
            '200': {
              description: 'HTML embebible para iframe o payload JSON si format=json',
            },
          },
        },
      },
    },
  };

  return NextResponse.json(spec, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=86400, s-maxage=86400',
    },
  });
}
