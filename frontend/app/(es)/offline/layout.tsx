import type { Metadata } from 'next';
import { BASE_URL } from '@/lib/constants';

export const metadata: Metadata = {
  title: 'Modo sin conexión',
  description: 'Consulta tus ofertas guardadas localmente mientras recuperas la conexión a internet.',
  robots: { index: false, follow: false },
  alternates: { canonical: `${BASE_URL}/offline` },
};

export default function OfflineLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
