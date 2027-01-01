import type { Metadata } from 'next';
import { loadSovaUsage } from '@/components/sova-stopped';
import { SovaUsageView } from '@/components/sova-usage-view';
import { requireAdmin } from '@/lib/admin';
import { showTestAccounts, testToggleHref } from '@/lib/owner-overview';
import { createServerSupabase } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Sova use' };

/** Sova use per coach (drawing admin-usage-v2): any admin, as the Coaches page; the database checks it again. */
export default async function SovaUsePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const showTest = showTestAccounts(sp.test);
  const usage = await loadSovaUsage(await createServerSupabase());
  return <SovaUsageView usage={usage} showTest={showTest} toggleHref={testToggleHref('/sova-use', sp, showTest)} now={new Date()} />;
}
