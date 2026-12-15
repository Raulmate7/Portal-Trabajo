import type { Metadata } from 'next';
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

export default async function PublicidadPage() {
  const metrics = await getB2BPortalMetrics();
  return <PublicidadClient metrics={metrics} />;
}
