import { redirect } from 'next/navigation';
import { sanitizeNextUrl } from '@/lib/urlSafety';

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function VerificarEmailRedirectPage({ searchParams }: Props) {
  const sp = await searchParams;
  const token = typeof sp.token === 'string' ? sp.token.trim() : '';
  const safeNext = typeof sp.next === 'string' ? sanitizeNextUrl(sp.next, '') : '';
  if (token) {
    const qs = new URLSearchParams();
    qs.set('token', token);
    if (safeNext) {
      qs.set('next', safeNext);
    }
    redirect(`/api/auth/verify-email?${qs.toString()}`);
  }
  const lang = typeof sp.lang === 'string' && sp.lang === 'en' ? '?lang=en' : '';
  redirect(`/login${lang}`);
}
