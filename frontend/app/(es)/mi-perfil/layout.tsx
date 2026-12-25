import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Mi Área Personal',
  description: 'Gestiona tus alertas de empleo IT, ofertas favoritas, suscripción y privacidad RGPD.',
  robots: { index: false, follow: false },
};

export default function MiPerfilLayout({ children }: { children: React.ReactNode }) {
  return children;
}
