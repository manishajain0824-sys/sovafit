import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/admin';
import { mainTab } from '@/lib/nav';

/** Home depends on the role. */
export default async function Home() {
  const admin = await requireAdmin();
  redirect(`/home/${mainTab(admin.role)}`);
}
