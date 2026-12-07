import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyAdminSessionTokenAsync } from '@/lib/adminAuth';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';
import OficinaClient from './OficinaClient';

export const metadata = {
  title: 'La Oficina 24/7 · Administración',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function AdminOficinaPage() {
  const cookieStore = await cookies();
  const sessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
  const isAuthorized = await verifyAdminSessionTokenAsync(sessionToken);

  if (!isAuthorized) {
    redirect('/admin');
  }

  return <OficinaClient initialData={null} />;
}
