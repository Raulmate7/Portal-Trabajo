import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';

export const dynamic = 'force-dynamic';

const SLUG_RE = /^[a-z0-9-]{2,200}$/;

export async function POST(request: NextRequest) {
  let body: { slug?: unknown; event?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
  const eventType = body.event === 'cta_click' ? 'cta_click' : body.event === 'view' ? 'view' : null;

  if (!SLUG_RE.test(slug) || !eventType) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 });
  }

  // Sin cookies, sin IPs y sin datos personales (RGPD-by-design)
  try {
    if (eventType === 'view') {
      await pool.query(
        `UPDATE blog_posts SET views_count = views_count + 1 WHERE slug = $1`,
        [slug]
      );
      await pool.query(
        `INSERT INTO blog_post_metrics_daily (slug, metric_date, internal_views)
         VALUES ($1, CURDATE(), 1)
         ON DUPLICATE KEY UPDATE internal_views = internal_views + 1`,
        [slug]
      );
    } else {
      await pool.query(
        `UPDATE blog_posts SET cta_clicks_count = cta_clicks_count + 1 WHERE slug = $1`,
        [slug]
      );
      await pool.query(
        `INSERT INTO blog_post_metrics_daily (slug, metric_date, cta_job_clicks)
         VALUES ($1, CURDATE(), 1)
         ON DUPLICATE KEY UPDATE cta_job_clicks = cta_job_clicks + 1`,
        [slug]
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Error recording blog content metrics:', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
