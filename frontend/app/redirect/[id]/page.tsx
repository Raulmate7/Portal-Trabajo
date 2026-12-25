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
import { hashClientIp } from '@/lib/ipHash';
import { execLocalRedisCommands, pickClientIpFromHeaders } from '@/lib/rate-limit';
import RedirectClient from './RedirectClient';

const SAFE_REL_PATH = /^\/(?!\/)[a-zA-Z0-9/_-]{1,200}$/;
const BLOCKED_MODERATION_STATUSES = new Set(['pending_ai', 'flagged_ai', 'manual_rejected']);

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

async function shouldCountRedirectClick(jobId: string): Promise<boolean> {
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
    const redisUrl = (process.env.REDIS_URL || '').trim();
    if (redisUrl) {
      const ipHash = hashClientIp(pickClientIpFromHeaders((name) => hdrs.get(name))).slice(0, 24);
      const dedupKey = `redirect:click:${jobId}:${ipHash}`;
      try {
        const [setRes] = await execLocalRedisCommands(redisUrl, [['SET', dedupKey, '1', 'EX', '1800', 'NX']]);
        if (setRes !== 'OK') return false;
      } catch {
        // Si Redis falla transitoriamente, permitir el conteo sin bloquear el redirect
      }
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
      `SELECT id, title, title_es, company, location, url_source, is_active, moderation_status
       FROM jobs
       WHERE id = $1
       LIMIT 1`,
      [numericId]
    );
    const job = res.rows[0] || null;
    if (job && BLOCKED_MODERATION_STATUSES.has(String(job.moderation_status || '').toLowerCase())) {
      return { job: null };
    }
    if (job && job.is_active && (await shouldCountRedirectClick(String(numericId)))) {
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
        const redirectPath = String(tombRes.rows?.[0]?.redirect_path || '').trim();
        if (redirectPath && SAFE_REL_PATH.test(redirectPath)) {
          return { tombstoneRedirect: redirectPath };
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
  if ('tombstoneRedirect' in lookup && lookup.tombstoneRedirect && SAFE_REL_PATH.test(lookup.tombstoneRedirect)) {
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
    const sep = queryParam ? '&' : '?';
    redirect(`/job/${getJobSlug(job)}${queryParam}${sep}link_error=1`);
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
