import { notFound } from 'next/navigation';
import { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { verifyAdminSessionTokenAsync, verifyAdminTrustedDeviceTokenAsync } from '@/lib/adminAuth';
import { isLikelyBotUserAgent, isPrefetchRequest } from '@/lib/metricsCollect';
import { isSafePublicUrlWithDns } from '@/lib/urlSafetyServer';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';
import RedirectClient from './RedirectClient';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;

  return {
    title: 'Redirigiendo a la oferta... | Portal Trabajo IT',
    description: 'Accede directamente a la oferta de empleo seleccionada.',
    robots: { index: false, follow: false },
    alternates: {
      canonical: `${BASE_URL}/redirect/${id}`,
    },
  };
}

async function shouldCountRedirectClick(): Promise<boolean> {
  try {
    const hdrs = await headers();
    const ua = hdrs.get('user-agent') || '';
    if (isLikelyBotUserAgent(ua) || isPrefetchRequest(hdrs)) {
      return false;
    }
    const cookieStore = await cookies();
    const adminSession = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
    const trustedDevice = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_trusted_device');
    if (
      (adminSession && (await verifyAdminSessionTokenAsync(adminSession))) ||
      (trustedDevice && (await verifyAdminTrustedDeviceTokenAsync(trustedDevice)))
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function getJobRedirectData(id: string) {
  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT id, title, company, url_source FROM jobs WHERE id = $1 AND is_active = TRUE LIMIT 1`,
      [id]
    );
    const job = res.rows[0] || null;
    if (job && (await shouldCountRedirectClick())) {
      // FUNC-034: Esperar actualización de clics antes de liberar conexión en finally
      try {
        await client.query("UPDATE jobs SET clicks_count = COALESCE(clicks_count, 0) + 1 WHERE id = $1", [id]);
      } catch (e) {
        console.error('Error incrementing clicks:', e);
      }
    }
    return job;
  } catch (error) {
    console.error('Error fetching job redirect data:', error);
    return null;
  } finally {
    client.release();
  }
}

export default async function RedirectPage({ params, searchParams }: Props) {
  const { id } = await params;
  const resolvedSearch = await searchParams;
  const lang = resolvedSearch.lang === 'en' ? 'en' : 'es';

  const job = await getJobRedirectData(id);

  if (!job || !job.url_source || !(await isSafePublicUrlWithDns(job.url_source))) {
    notFound();
  }

  return (
    <RedirectClient
      url={job.url_source}
      company={job.company}
      title={job.title}
      lang={lang}
    />
  );
}
