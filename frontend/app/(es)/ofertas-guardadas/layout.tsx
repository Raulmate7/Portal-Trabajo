import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Mis Ofertas Guardadas',
  description: 'Consulta tus ofertas de empleo IT guardadas en este navegador o sincronizadas con tu cuenta.',
  robots: { index: false, follow: false },
};

export default function OfertasGuardadasLayout({ children }: { children: React.ReactNode }) {
  return children;
}
