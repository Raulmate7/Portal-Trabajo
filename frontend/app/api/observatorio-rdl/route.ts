import { NextRequest, NextResponse } from 'next/server';
import { formatRdlObservatoryCsv, getRdlObservatoryStats } from '@/lib/rdlObservatory';

export const revalidate = 3600;

export async function GET(req: NextRequest) {
  const format = req.nextUrl.searchParams.get('format')?.toLowerCase();
  const stats = await getRdlObservatoryStats();

  if (format === 'csv') {
    const csv = formatRdlObservatoryCsv(stats);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="observatorio-rdl-39-2026.csv"',
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  return NextResponse.json(stats, {
    status: 200,
    headers: {
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200',
    },
  });
}
