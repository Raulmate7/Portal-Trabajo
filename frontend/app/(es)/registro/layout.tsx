import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Crear cuenta gratuita',
  description: 'Regístrate gratis en Portal Trabajo IT para guardar ofertas en la nube y configurar alertas IT.',
  robots: { index: false, follow: false },
};

export default function RegistroLayout({ children }: { children: React.ReactNode }) {
  return children;
}
