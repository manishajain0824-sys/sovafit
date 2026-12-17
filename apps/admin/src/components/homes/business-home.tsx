import { BarChart, Card, Grid, Note, SampleBadge, StatusPill, Tile } from '@/components/ds';
import styles from '@/components/ds/ds.module.css';
import { HealthRunButton } from '@/components/health-run-button';
import { NeedsYou } from '@/components/homes/needs-you';
import { PeriodSwitch } from '@/components/homes/period-switch';
import { LocalTime } from '@/components/local-time';
import type { Period } from '@/lib/period';
import { fromJson } from '@/lib/admin-data';
import { billingCounts } from '@/lib/billing';
import { loadBillingByWorkspace } from '@/lib/billing-data';
import type { HealthRun } from '@/lib/health-checks';
import { coachNumbers, dailyCheck, freeAccess, meterText, trend, versus } from '@/lib/home';
import type { OwnerOverview } from '@/lib/owner-overview';
import { roleAtLeast, type AdminRole } from '@/lib/roles';
import { createServerSupabase } from '@/lib/supabase/server';

/** Made up until the "Healthy" rule is built (plan 3.2). Always shown marked as sample. */
const SAMPLE_REASONS = ['1 coach has been quiet for 14 days', 'Email delivery has not been checked this week'];
const SAMPLE_ACTIVE = [{ label: '3 weeks ago', value: 21 }, { label: '2 weeks ago', value: 24 }, { label: 'last week', value: 23 }, { label: 'this week', value: 27 }];

/** Business: how the company is doing. Money tiles are for owners only. */
export async function BusinessHome({ role, period }: { role: AdminRole; period: Period }) {
  const supabase = await createServerSupabase();
  const [coachRows, billing, healthRun, overview] = await Promise.all([
    supabase.rpc('admin_coaches'),
    loadBillingByWorkspace(supabase),
    supabase.rpc('admin_health_latest'),
    supabase.rpc('admin_owner_overview', { p_show_test: false }),
  ]);
  if (coachRows.error) throw new Error(`Could not load coaches: ${coachRows.error.message}`);
  // A failed read shows as "Not checked" or no comparison, never as a pass.
  const run = healthRun.error ? null : fromJson<HealthRun>(healthRun.data);
  const growth = overview.error ? null : fromJson<OwnerOverview>(overview.data).growth;
  const now = new Date();
  const check = dailyCheck(run, now);
  const n = coachNumbers(coachRows.data);
  const rows = [...billing.values()].filter((b) => !b.is_test);
  const counts = billingCounts(rows, now);
  const free = freeAccess(rows);
  const asOf = <>As of <LocalTime iso={now.toISOString()} kind="time" /></>;
  const compare = (pair: { this_week: number; last_week: number } | undefined, what: string) =>
    period === 'week' && pair ? `${what}: ${versus(pair)}` : `${period === 'week' ? 'Weekly' : 'Monthly'} comparison: not measured yet`;
  return (
    <>
      <Note>Updated <LocalTime iso={now.toISOString()} kind="time" />.</Note>
      <Card title="Company health" hero>
        <SampleBadge />
        <p className={styles.word}>Watch</p>
        <ul className={styles.reasons}>
          {SAMPLE_REASONS.map((r) => <li key={r}>{r}</li>)}
        </ul>
        <Note>This word and these reasons are made up: the “Healthy” rule is not built yet.</Note>
        <hr className={styles.divider} />
        <p className={styles.itemTitle}>Real daily check</p>
        <StatusPill tone={check.tone}>{check.word}</StatusPill>
        <Note>
          {check.reason} {run?.run_at ? <>Last daily check <LocalTime iso={run.run_at} kind="ago" />.</> : null}
        </Note>
        {roleAtLeast(role, 'support') ? <HealthRunButton label="Run check now" /> : <Note>Ask an owner to run a check.</Note>}
      </Card>
      <NeedsYou canAct={roleAtLeast(role, 'support')} />
      <Card title="Growing or breaking">
        <PeriodSwitch current={period} />
        {period === 'week' && growth ? (
          <ul className={styles.items}>
            {([['New coaches', growth.new_coaches], ['Clients added', growth.clients_added]] as const).map(([label, pair]) => (
              <li key={label} className={styles.item}>
                <span className={styles.itemTitle}>{label}: {pair.this_week}</span>
                <StatusPill tone={trend(pair).tone}>{trend(pair).word}</StatusPill>
                <span className={styles.note}>{versus(pair)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Note>{period === 'month' ? 'Monthly trends are not measured yet. Choose This week to compare.' : 'The weekly figures could not be loaded. Reload the page to try again.'}</Note>
        )}
        <SampleBadge />
        <BarChart title="Active clients" points={SAMPLE_ACTIVE} />
      </Card>
      <Card title="Free-plan limits">
        <ul className={styles.items}>
          <li className={styles.item}><span className={styles.itemTitle}>Database used: {meterText(run, 'db_size')}</span><span className={styles.note}>From the last daily check.</span></li>
          <li className={styles.item}><span className={styles.itemTitle}>File storage used: {meterText(run, 'storage_size')}</span><span className={styles.note}>From the last daily check.</span></li>
          <li className={styles.item}><span className={styles.itemTitle}>App builds, push messages and email used: Not measured yet</span><span className={styles.note}>Check each service until this is built.</span></li>
          <li className={styles.item}><span className={styles.itemTitle}>Last backup: Not measured yet</span><span className={styles.note}>Ask a developer to confirm it until this is built.</span></li>
          <li className={styles.item}><span className={styles.itemTitle}>Months left before a limit: about 14</span><SampleBadge /><span className={styles.note}>Made up: the forecast is not built yet.</span></li>
        </ul>
      </Card>
      <Grid compact>
        <Tile label="Coaches" value={n.coaches} note={`${n.active} active in the last 3 days, ${n.inactive} quiet 14 days or more`}>
          <Note>{compare(growth?.new_coaches, 'New')}</Note>
          <Note>{asOf}</Note>
        </Tile>
        <Tile label="Clients" value={n.clients} note="Across all coaches">
          <Note>{compare(growth?.clients_added, 'Added')}</Note>
          <Note>{asOf}</Note>
        </Tile>
        <Tile label="Trials" value={counts.trialsActive} note={counts.trialsEnding > counts.trialsEnded ? `${counts.trialsEnding - counts.trialsEnded} end in the next 3 days` : 'Nothing ending soon'}>
          {counts.trialsEnded ? <Note>{counts.trialsEnded} already ended</Note> : null}
          <Note>{compare(undefined, '')}</Note>
          <Note>{asOf}</Note>
        </Tile>
        <Tile label="Free access" value={free.count} note={free.earliestEnd ? <>Earliest ends <LocalTime iso={free.earliestEnd} kind="date" /></> : free.count ? 'No end date set' : 'Nobody has free access'}>
          <Note>{compare(undefined, '')}</Note>
          <Note>{asOf}</Note>
        </Tile>
        {role === 'owner' ? <Tile label="Money" value="Not live yet" note="Billing is not switched on, so nobody is charged." /> : null}
      </Grid>
    </>
  );
}
