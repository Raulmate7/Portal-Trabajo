import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Gestión de baja de alertas',
  description: 'Cancela en un clic tu suscripción a las alertas y comunicaciones de Portal Trabajo IT.',
  robots: { index: false, follow: false },
};

export default function DarseDeBajaLayout({ children }: { children: React.ReactNode }) {
  return children;
}
