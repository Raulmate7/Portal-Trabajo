import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Recuperar contraseña',
  description: 'Restablece de forma segura la contraseña de tu cuenta en Portal Trabajo IT.',
  robots: { index: false, follow: false },
};

export default function RecuperarPasswordLayout({ children }: { children: React.ReactNode }) {
  return children;
}
