import { redirect } from 'next/navigation';

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function BajaRedirectPage({ searchParams }: Props) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  for (const key of ['email', 'token', 'lang', 'success']) {
    const val = sp[key];
    if (typeof val === 'string' && val) qs.set(key, val);
  }
  const suffix = qs.toString();
  redirect(suffix ? `/darse-de-baja?${suffix}` : '/darse-de-baja');
}
