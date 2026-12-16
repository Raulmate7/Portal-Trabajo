import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { BASE_URL } from '@/lib/constants';
import { sanitizeNextUrl } from '@/lib/urlSafety';

export const metadata: Metadata = {
  title: 'Mi Perfil de Candidato',
  robots: { index: false, follow: false },
  alternates: { canonical: `${BASE_URL}/mi-perfil` },
};

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function PerfilRedirectPage({ searchParams }: Props) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  for (const key of ['email', 'token', 'lang', 'verified']) {
    const val = sp[key];
    if (typeof val === 'string' && val) qs.set(key, val);
  }
  if (typeof sp.next === 'string' && sp.next) {
    const safeNext = sanitizeNextUrl(sp.next, '');
    if (safeNext) qs.set('next', safeNext);
  }
  const suffix = qs.toString();
  redirect(suffix ? `/mi-perfil?${suffix}` : '/mi-perfil');
}
