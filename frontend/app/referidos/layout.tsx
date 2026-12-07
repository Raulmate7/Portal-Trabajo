import type { Metadata } from 'next';
import { BASE_URL } from '@/lib/constants';

export const metadata: Metadata = {
  title: 'Programa de Referidos IT',
  description: 'Comparte Portal Trabajo IT con otros desarrolladores o empresas tech y desbloquea ventajas exclusivas.',
  alternates: { canonical: `${BASE_URL}/referidos` },
};

export default function ReferidosLayout({ children }: { children: React.ReactNode }) {
  return children;
}
