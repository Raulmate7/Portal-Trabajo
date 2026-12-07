import { redirect } from 'next/navigation';

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function VerificarEmailRedirectPage({ searchParams }: Props) {
  const sp = await searchParams;
  const token = typeof sp.token === 'string' ? sp.token.trim() : '';
  if (token) {
    const qs = new URLSearchParams();
    qs.set('token', token);
    if (typeof sp.next === 'string' && sp.next.startsWith('/') && !sp.next.startsWith('//')) {
      qs.set('next', sp.next);
    }
    redirect(`/api/auth/verify-email?${qs.toString()}`);
  }
  const lang = typeof sp.lang === 'string' && sp.lang === 'en' ? '?lang=en' : '';
  redirect(`/login${lang}`);
}
