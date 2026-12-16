import type { SupabaseClient } from '@supabase/supabase-js';
import { ROSTER_METRICS, inbodyRoster } from '@caltracker/shared';
import type { Database, IsoDate, RosterRow } from '@caltracker/shared';
import { firstPageCount, readAll } from './coach-home';

/**
 * Every current client's InBody scans, for Clients › InBody scans (and the same screen under Assessments). Three
 * workspace-scoped reads through RLS with the coach's own session, never one per client. Only coach-entered scans
 * count (a client's own weigh-ins are not scans), as for "Scan due" on Home; only the list's four measures are read.
 */
export async function loadInbodyRoster(supabase: SupabaseClient<Database>, workspaceId: string, today: IsoDate): Promise<RosterRow[]> {
  const membersP = Promise.resolve(supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client'));
  const namesP = membersP.then(async (members) => {
    const ids = members.data?.map((m) => m.user_id) ?? [];
    return ids.length ? await supabase.from('profiles').select('id, first_name, last_name').in('id', ids) : { data: [], error: null };
  });
  const [members, profiles, scans] = await Promise.all([
    membersP,
    namesP,
    readAll(
      (from, to, withCount) =>
        supabase
          .from('body_measurements')
          .select('id, client_id, measured_on, created_at, body_measurement_values(metric_key, value)', firstPageCount(withCount))
          .eq('workspace_id', workspaceId)
          .eq('source', 'coach')
          .in('body_measurement_values.metric_key', [...ROSTER_METRICS])
          .order('measured_on', { ascending: false })
          .order('id')
          .range(from, to),
      'body scans',
      (s) => s.id,
    ),
  ]);
  if (members.error) throw new Error(`Could not load clients: ${members.error.message}`);
  if (profiles.error) throw new Error(`Could not load client names: ${profiles.error.message}`);
  const nameOf = new Map((profiles.data ?? []).map((p) => [p.id, p]));
  return inbodyRoster(
    members.data.map((m) => ({ id: m.user_id, firstName: nameOf.get(m.user_id)?.first_name ?? '', lastName: nameOf.get(m.user_id)?.last_name ?? '' })),
    scans.map((s) => ({
      clientId: s.client_id,
      measuredOn: s.measured_on,
      createdAt: s.created_at,
      values: Object.fromEntries(s.body_measurement_values.map((v) => [v.metric_key, Number(v.value)])),
    })),
    today,
  );
}
