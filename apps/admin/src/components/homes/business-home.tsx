import { Card, Grid, LinkRow, NotBuilt, Note, StatusPill, Tile } from '@/components/ds';
import { fromJson } from '@/lib/admin-data';
import { billingCounts } from '@/lib/billing';
import { loadBillingByWorkspace } from '@/lib/billing-data';
import { agoLabel, dateLabel } from '@/lib/format';
import type { HealthRun } from '@/lib/health-checks';
import { coachNumbers, dailyCheck, freeAccess, meterText } from '@/lib/home';
import type { AdminRole } from '@/lib/roles';
import { createServerSupabase } from '@/lib/supabase/server';

/** Business: how the company is doing. Money tiles are for owners only. */
export async function BusinessHome({ role }: { role: AdminRole }) {
  const supabase = await createServerSupabase();
  const [coachRows, billing, healthRun] = await Promise.all([
    supabase.rpc('admin_coaches'),
    loadBillingByWorkspace(supabase),
    supabase.rpc('admin_health_latest'),
  ]);
  if (coachRows.error) throw new Error(`Could not load coaches: ${coachRows.error.message}`);
  // A failed health read shows as "Not checked", never as a pass.
  const run = healthRun.error ? null : fromJson<HealthRun>(healthRun.data);
  const now = new Date();
  const check = dailyCheck(run, now);
  const n = coachNumbers(coachRows.data);
  const rows = [...billing.values()].filter((b) => !b.is_test);
  const counts = billingCounts(rows, now);
  const free = freeAccess(rows);
  return (
    <>
      <Card title="Daily check" hero>
        <StatusPill tone={check.tone}>{check.word}</StatusPill>
        <Note>
          {check.reason} {run?.run_at ? `Last run ${agoLabel(run.run_at, now)}.` : ''} The full “Healthy” rule is not built yet.
        </Note>
      </Card>
      <Grid>
        <Tile label="Coaches" value={n.coaches} note={`${n.active} active in the last 3 days, ${n.inactive} quiet 14 days or more`} />
        <Tile label="Clients" value={n.clients} note="across all coaches" />
        <Tile label="Trials" value={counts.trialsActive} note={`${counts.trialsEnding} ending in 3 days or ended`} />
        <Tile label="Free access" value={free.count} note={free.earliestEnd ? `Earliest ends ${dateLabel(free.earliestEnd, 'UTC')}` : free.count ? 'No end date set' : 'Nobody has free access'} />
        <Tile label="App health" value={meterText(run, 'db_size')} note={`database used, storage ${meterText(run, 'storage_size')}`} />
        {role === 'owner' ? <Tile label="Money" value="Not live yet" note="Billing is not switched on, so nobody is charged." /> : null}
      </Grid>
      <NotBuilt title="Needs you">One list of what to act on, with Done and Snooze.</NotBuilt>
      <LinkRow links={[{ href: '/overview', label: 'Full overview' }, { href: '/coaches', label: 'Coaches' }]} />
    </>
  );
}
