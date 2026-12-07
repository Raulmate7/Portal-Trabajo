import { NextResponse } from 'next/server';
import { getJobStatsByCcaa } from '@/lib/ccaaStats';

export const revalidate = 3600;

export async function GET() {
  try {
    const stats = await getJobStatsByCcaa();
    const totalActiveJobs = stats.reduce((sum, s) => sum + s.count, 0);
    return NextResponse.json(
      {
        updatedAt: new Date().toISOString(),
        totalActiveJobs,
        regions: stats.map(({ name, code, count, averageSalary }) => ({
          name,
          code,
          activeJobs: count,
          averageAnnualSalaryEur: averageSalary,
        })),
      },
      {
        headers: {
          'Cache-Control': 'public, max-age=3600, s-maxage=3600',
        },
      }
    );
  } catch (error) {
    console.error('Error serving /api/stats/ccaa:', error);
    return NextResponse.json({ error: 'Failed to load CCAA stats' }, { status: 500 });
  }
}
