import type { Metadata } from 'next';
import pool from '@/lib/db';
import { getB2BPortalMetrics } from '@/lib/b2bMetrics';
import PublicidadClient from './PublicidadClient';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Publicidad y Media Kit B2B — Patrocina Portal Trabajo IT',
  description:
    'Anúnciate ante miles de desarrolladores activos en España. Newsletter patrocinada, banners nativos sin ad-blockers y ofertas destacadas.',
  alternates: {
    canonical: '/publicidad',
  },
};

async function getNextAvailableNewsletterDates(): Promise<string[]> {
  const booked = new Set<string>();
  try {
    const res = await pool.query(
      "SELECT DATE_FORMAT(scheduled_edition_date, '%Y-%m-%d') AS d FROM newsletter_sponsors WHERE status = 'aprobado' AND scheduled_edition_date >= CURDATE()"
    );
    for (const r of res.rows || []) {
      if (r.d) booked.add(String(r.d));
    }
  } catch {
    // Columna opcional antes de migración
  }

  const dates: string[] = [];
  const cursor = new Date();
  cursor.setUTCHours(12, 0, 0, 0);
  // Próximos jueves de envío semanal (día 4 UTC) excluyendo fechas reservadas
  for (let i = 1; i <= 70 && dates.length < 3; i++) {
    const candidate = new Date(cursor.getTime() + i * 86400_000);
    if (candidate.getUTCDay() === 4) {
      const iso = candidate.toISOString().slice(0, 10);
      if (!booked.has(iso)) {
        dates.push(iso);
      }
    }
  }
  return dates;
}

export default async function PublicidadPage() {
  const [metrics, availableDates] = await Promise.all([
    getB2BPortalMetrics(),
    getNextAvailableNewsletterDates(),
  ]);
  return <PublicidadClient metrics={metrics} availableDates={availableDates} />;
}
