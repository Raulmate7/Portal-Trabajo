import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyAdminSessionTokenAsync } from '@/lib/adminAuth';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';
import MetricasClient from './MetricasClient';

export const metadata = {
  title: 'Métricas Privadas y Pagos | Portal Trabajo IT',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function AdminMetricasPage() {
  const cookieStore = await cookies();
  const sessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
  const isAuthorized = await verifyAdminSessionTokenAsync(sessionToken);

  if (!isAuthorized) {
    redirect('/admin');
  }

  return <MetricasClient />;
}
