import { cookies } from 'next/headers';
import { verifyAdminSessionTokenAsync } from '@/lib/adminAuth';
import AdminLoginForm from '../AdminLoginForm';
import OficinaClient from './OficinaClient';

export const metadata = {
  title: 'La Oficina 24/7 | Administración Portal Trabajo IT',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function AdminOficinaPage() {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get('admin_session')?.value;
  const isAuthorized = await verifyAdminSessionTokenAsync(sessionToken);

  if (!isAuthorized) {
    return <AdminLoginForm />;
  }

  return <OficinaClient initialData={null} />;
}
