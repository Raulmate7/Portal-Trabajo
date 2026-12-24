import { NextResponse } from 'next/server';
import { buildOpenApiSpec } from '@/lib/apiSpec';

export const revalidate = 86400;

export async function GET() {
  return NextResponse.json(buildOpenApiSpec(), {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=86400, s-maxage=86400',
    },
  });
}
