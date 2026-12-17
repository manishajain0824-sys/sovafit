import type { Metadata } from 'next';
import { MountainPage, PageHeader } from '@/components/ui';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { loadAutomationRuns, loadAutomationSettings } from '@/lib/automations';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadClientCards, loadInsightRules } from '@/lib/insights';
import { InsightRules } from './insight-rules';
import { AutomationsView, type ClientOption } from './automations-view';

export const metadata: Metadata = { title: 'Automations' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Coach > Automations (A1 PR 3): ready-made automations with on/off switches, bounded numbers and editable client
 * wording, for all clients or one (`?client=<id>`). Reads go through the coach's session (RLS: coach of the workspace
 * only); writes through save_automation_setting.
 */
export default async function AutomationsPage({ searchParams }: { searchParams: Promise<{ client?: string | string[] }> }) {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const q = (await searchParams).client;
  const asked = (Array.isArray(q) ? q[0] : q) ?? '';

  const members = await supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client');
  if (members.error) throw new Error(`Could not load clients: ${members.error.message}`);
  const ids = members.data.map((m) => m.user_id);
  const profiles = ids.length ? await supabase.from('profiles').select('id, first_name, last_name').in('id', ids) : { data: [], error: null };
  if (profiles.error) throw new Error(`Could not load client names: ${profiles.error.message}`);
  const clients: ClientOption[] = profiles.data
    .map((p) => ({ id: p.id, name: `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || 'Client' }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // Only one of the coach's own current clients scopes the page; anything else shows "All my clients".
  const clientId = UUID.test(asked) && ids.includes(asked) ? asked : null;

  const [rows, runs, rules, cards] = await Promise.all([
    loadAutomationSettings(supabase, workspaceId, clientId),
    loadAutomationRuns(supabase, workspaceId, clientId),
    clientId ? Promise.resolve(null) : loadInsightRules(supabase, workspaceId),
    clientId ? Promise.resolve(null) : loadClientCards(supabase, workspaceId),
  ]);

  return (
    <MountainPage>
      <PageHeader
        title="Automations"
        subtitle="Ready-made messages that go out by themselves. All start off. Your clients only ever get friendly, positive ones."
        action={<NotificationBell placement="phone" />}
      />
      <AutomationsView clients={clients} clientId={clientId} rows={rows} runs={runs} />
      {rules && cards ? <InsightRules settings={rules} cards={cards} /> : null}
    </MountainPage>
  );
}
