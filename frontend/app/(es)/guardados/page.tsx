import { redirect } from 'next/navigation';

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function GuardadosRedirectPage({ searchParams }: Props) {
  const sp = await searchParams;
  const lang = typeof sp.lang === 'string' && sp.lang === 'en' ? '?lang=en' : '';
  redirect(`/ofertas-guardadas${lang}`);
}
