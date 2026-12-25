import RemoteLandingPage, { generateMetadata as baseGenerateMetadata } from '@/app/(es)/trabajo-remoto/page';
import { Metadata } from 'next';

export const revalidate = 900;

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const sp = await searchParams;
  return baseGenerateMetadata({ searchParams: Promise.resolve({ ...sp, lang: 'en' }) });
}

export default async function EnRemoteLandingPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  return <RemoteLandingPage searchParams={Promise.resolve({ ...sp, lang: 'en' })} />;
}
