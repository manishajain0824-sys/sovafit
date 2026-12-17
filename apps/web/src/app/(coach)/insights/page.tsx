import type { Metadata } from 'next';
import { MountainPage, PageHeader } from '@/components/ui';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { requireCoach } from '@/lib/auth';
import { isCategory, loadDrafts, loadInsights } from '@/lib/insights';
import { createServerSupabase } from '@/lib/supabase/server';
import { InsightsView } from './insights-view';

export const metadata: Metadata = { title: 'Insights' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/**
 * Coach > Insights and alerts (I1 PR 6): patterns Sovafit noticed in the clients' data, only for the coach, and the
 * weekly check-in drafts waiting for Send. Reads go through the coach's session (RLS); changes through act_on_insight
 * and act_on_weekly_draft.
 */
export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ category?: string | string[]; open?: string | string[] }> }) {
  const { workspaceId } = await requireCoach();
  const sp = await searchParams;
  const cat = first(sp.category);
  const open = first(sp.open);
  const supabase = await createServerSupabase();
  const [rows, drafts] = await Promise.all([loadInsights(supabase, workspaceId), loadDrafts(supabase, workspaceId)]);
  return (
    <MountainPage>
      <PageHeader title="Insights and alerts" subtitle="Patterns Sovafit noticed in your clients' data. Only you see these." action={<NotificationBell placement="phone" />} />
      <InsightsView rows={rows} drafts={drafts} basePath="/insights" category={isCategory(cat) ? cat : 'all'} openId={UUID.test(open) ? open : null} />
    </MountainPage>
  );
}
