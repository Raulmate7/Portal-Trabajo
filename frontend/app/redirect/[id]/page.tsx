import { notFound, redirect } from 'next/navigation';
import { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { verifyAdminSessionTokenAsync, verifyAdminTrustedDeviceTokenAsync } from '@/lib/adminAuth';
import { isLikelyBotUserAgent, isPrefetchRequest } from '@/lib/metricsCollect';
import { isSafePublicUrlWithDns } from '@/lib/urlSafetyServer';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';
import { getJobSlug, getNumericId } from '@/lib/slug';
import RedirectClient from './RedirectClient';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;

  return {
    title: 'Redirigiendo a la oferta...',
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
      (trustedDevice && (await verifyAdminTrustedDeviceTokenAsync(trustedDevice, ua)))
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function getJobRedirectData(rawId: string) {
  const numericId = getNumericId(rawId);
  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT id, title, title_es, company, location, url_source, is_active
       FROM jobs
       WHERE id = $1
       LIMIT 1`,
      [numericId]
    );
    const job = res.rows[0] || null;
    if (job && job.is_active && (await shouldCountRedirectClick())) {
      // FUNC-034: Esperar actualización de clics antes de liberar conexión en finally
      try {
        await client.query("UPDATE jobs SET clicks_count = COALESCE(clicks_count, 0) + 1 WHERE id = $1", [numericId]);
      } catch (e) {
        console.error('Error incrementing clicks:', e);
      }
    }
    if (!job) {
      try {
        const tombRes = await client.query(
          'SELECT redirect_path FROM expired_jobs_tombstones WHERE job_id = $1 LIMIT 1',
          [numericId]
        );
        const redirectPath = tombRes.rows?.[0]?.redirect_path;
        if (redirectPath) {
          return { tombstoneRedirect: String(redirectPath) };
        }
      } catch {}
    }
    return { job };
  } catch (error) {
    console.error('Error fetching job redirect data:', error);
    return { job: null };
  } finally {
    client.release();
  }
}

export default async function RedirectPage({ params, searchParams }: Props) {
  const { id } = await params;
  const resolvedSearch = await searchParams;
  const lang = resolvedSearch.lang === 'en' ? 'en' : 'es';
  const queryParam = lang === 'en' ? '?lang=en' : '';

  const lookup = await getJobRedirectData(id);
  if ('tombstoneRedirect' in lookup && lookup.tombstoneRedirect) {
    redirect(lookup.tombstoneRedirect);
  }
  const job = lookup.job;
  if (!job) {
    notFound();
  }

  // CAT-021: Si la oferta caducó, redirigir a la ficha del portal (donde verá vacantes activas similares)
  if (!job.is_active) {
    redirect(`/job/${getJobSlug(job)}${queryParam}`);
  }

  if (!job.url_source || !(await isSafePublicUrlWithDns(job.url_source))) {
    redirect(`/job/${getJobSlug(job)}${queryParam}`);
  }

  return (
    <RedirectClient
      jobId={job.id}
      url={job.url_source}
      company={job.company}
      title={lang === 'en' ? job.title : (job.title_es || job.title)}
      lang={lang}
      fast={resolvedSearch.fast === '1'}
    />
  );
}
