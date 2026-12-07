import { redirect } from 'next/navigation';

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function RestablecerPasswordRedirectPage({ searchParams }: Props) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  for (const key of ['token', 'lang', 'next']) {
    const val = sp[key];
    if (typeof val === 'string' && val) qs.set(key, val);
  }
  const suffix = qs.toString();
  redirect(suffix ? `/recuperar-password?${suffix}` : '/recuperar-password');
}
