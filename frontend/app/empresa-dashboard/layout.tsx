import type { Metadata } from 'next';
import { BASE_URL } from '@/lib/constants';

export const metadata: Metadata = {
  title: 'Panel de Empresa y Métricas B2B',
  description: 'Consulta impresiones, clics y estado de tus ofertas publicadas en Portal Trabajo IT.',
  robots: {
    index: false,
    follow: false,
  },
  alternates: {
    canonical: `${BASE_URL}/empresa-dashboard`,
  },
};

export default function EmpresaDashboardLayout({ children }: { children: React.ReactNode }) {
  return children;
}
