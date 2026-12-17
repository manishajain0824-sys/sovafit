import type { ReactNode } from 'react';
import { AdminShell } from '@/components/admin-shell';
import { requireAdmin } from '@/lib/admin';
import { isProductionEnv } from '@/lib/roles';
import { currentTheme } from '@/lib/theme-server';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const admin = await requireAdmin();
  const theme = await currentTheme();
  return (
    <AdminShell name={admin.name} role={admin.role} theme={theme} staging={!isProductionEnv(process.env.NEXT_PUBLIC_APP_ENV)}>
      {children}
    </AdminShell>
  );
}
