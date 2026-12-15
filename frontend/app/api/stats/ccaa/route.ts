import { NextRequest, NextResponse } from 'next/server';
import { getJobStatsByCcaa } from '@/lib/ccaaStats';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const tech = req.nextUrl.searchParams.get('tech');
    const stats = await getJobStatsByCcaa(tech);
    return NextResponse.json({ stats, tech: tech || null });
  } catch (error) {
    console.error('Error in /api/stats/ccaa:', error);
    return NextResponse.json({ error: 'Error fetching map statistics' }, { status: 500 });
  }
}
