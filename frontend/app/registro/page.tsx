import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/userAuth';
import { sanitizeNextUrl } from '@/lib/urlSafety';
import RegisterClient from './RegisterClient';

export const dynamic = 'force-dynamic';

type Props = {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function RegisterPage({ searchParams }: Props) {
  const sp = searchParams ? await searchParams : {};
  const reauth = sp.reauth === '1';
  if (!reauth) {
    const user = await getCurrentUser().catch(() => null);
    if (user) {
      const lang = sp.lang === 'en' ? 'en' : 'es';
      const nextRaw = typeof sp.next === 'string' ? sp.next : '';
      const fallback = lang === 'en' ? '/mi-perfil?lang=en' : '/mi-perfil';
      redirect(sanitizeNextUrl(nextRaw, fallback));
    }
  }
  return <RegisterClient />;
}
