import { NextRequest, NextResponse } from 'next/server';
import { getJobStatsByCcaa } from '@/lib/ccaaStats';
import { getClientIp, salariosLimiter } from '@/lib/rate-limit';
import { TECH_DETAILS } from '@/lib/salarios';
import { resolveTechTaxonomy } from '@/lib/techTaxonomy';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rl = await salariosLimiter.limitAsync(getClientIp(req));
  if (!rl.success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  try {
    const rawTech = (req.nextUrl.searchParams.get('tech') || '').trim().toLowerCase();
    const tax = rawTech ? resolveTechTaxonomy(rawTech) : null;
    const canonicalTech = tax?.salariesSlug || tax?.canonicalSlug || rawTech;
    const tech = canonicalTech && TECH_DETAILS[canonicalTech] ? canonicalTech : null;
    const rawStats = await getJobStatsByCcaa(tech);
    const stats = rawStats.map(({ name, code, count, averageSalary, medianSalary, remotePct }) => ({
      name,
      code,
      count,
      averageSalary,
      medianSalary,
      remotePct,
    }));
    const regions = stats.map((s) => ({
      name: s.name,
      code: s.code,
      activeJobs: s.count,
      averageAnnualSalaryEur: s.averageSalary,
    }));
    const totalActiveJobs = stats.reduce((acc, s) => acc + s.count, 0);

    return NextResponse.json(
      {
        updatedAt: new Date().toISOString(),
        totalActiveJobs,
        tech,
        stats,
        regions,
      },
      {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=1800, s-maxage=1800, stale-while-revalidate=600',
        },
      }
    );
  } catch (error) {
    console.error('Error in /api/stats/ccaa:', error);
    return NextResponse.json(
      { error: 'Error fetching map statistics' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
