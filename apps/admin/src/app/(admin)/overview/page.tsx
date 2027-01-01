import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/admin.module.css';
import { HealthBanner, HealthCard } from '@/components/health-card';
import { KpiTile } from '@/components/kpi-tile';
import { LocalTime } from '@/components/local-time';
import { PageHeader } from '@/components/page-header';
import { loadSovaUsage, SovaStoppedBanner } from '@/components/sova-stopped';
import { Panel } from '@/components/panel';
import { PeopleSearch } from '@/components/people-search';
import { Pill } from '@/components/pill';
import { TestToggle } from '@/components/test-toggle';
import { requireAdmin } from '@/lib/admin';
import { roleAtLeast } from '@/lib/roles';
import { healthIsStale, notificationChecksOk, type HealthRun } from '@/lib/health-checks';
import { fromJson, nameOr } from '@/lib/admin-data';
import { coachHealth, coachWeekLabel } from '@/lib/coach-health';
import { billingCounts, moneyLabel, paymentsSummary, planLabel, seatsLabel } from '@/lib/billing';
import { loadBillingByWorkspace } from '@/lib/billing-data';
import { agoLabel } from '@/lib/format';
import {
  productHealthItems,
  showTestAccounts,
  testToggleHref,
  weekTrend,
  type OwnerOverview,
  type WeekPair,
} from '@/lib/owner-overview';
import { loadPeople } from '@/lib/people';
import { isProductionEnv } from '@/lib/roles';
import { createServerSupabase } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Overview' };

type SearchParams = Record<string, string | string[] | undefined>;

function Stat({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue}>{value}</span>
      <span className={styles.statNote}>{note}</span>
    </div>
  );
}

export default async function OverviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const showTest = showTestAccounts(sp.test);
  const isOwner = roleAtLeast(admin.role, 'owner');
  const supabase = await createServerSupabase();
  const [overview, coachRows, people, billing, payments, healthRun, sovaUsage] = await Promise.all([
    supabase.rpc('admin_owner_overview', { p_show_test: showTest }),
    supabase.rpc('admin_coaches'),
    loadPeople(),
    loadBillingByWorkspace(supabase, admin.role),
    isOwner ? supabase.rpc('admin_billing_payments', { p_limit: 1000 }) : Promise.resolve({ data: [], error: null }),
    supabase.rpc('admin_health_latest'),
    // Sova stopped for every coach is an outage for them: the same banner as on Health.
    loadSovaUsage(supabase),
  ]);
  if (overview.error) throw new Error(`Could not load the overview: ${overview.error.message}`);
  if (coachRows.error) throw new Error(`Could not load coaches: ${coachRows.error.message}`);
  if (payments.error) throw new Error(`Could not load payments: ${payments.error.message}`);
  // A failed health read must not take the Overview down: the card just says nothing has run.
  const run = healthRun.error ? null : fromJson<HealthRun>(healthRun.data);
  const o = fromJson<OwnerOverview>(overview.data);
  const coaches = coachRows.data.filter((c) => showTest || !c.is_test);
  const now = new Date();
  // Billing counts are per workspace, test workspaces only with the switch on.
  const billingRows = [...billing.values()].filter((b) => showTest || !b.is_test);
  const counts = billingCounts(billingRows, now);
  const money = paymentsSummary(payments.data, now, showTest);
  const clientsCell = (workspaceId: string, clients: number) => {
    const b = billing.get(workspaceId);
    return b ? seatsLabel(b) : String(clients);
  };
  const planCell = (workspaceId: string) => {
    const b = billing.get(workspaceId);
    return b ? planLabel(b) : '—';
  };
  const health = productHealthItems(o.health, now, (iso) => agoLabel(iso, now));
  // Also reads the daily health checks, so this line can never say "all good" under a failing health check.
  const notificationsOk = !health.some((h) => h.tag === 'Not sending' || h.tag === 'Failed') && notificationChecksOk(run);
  const g = o.growth;
  const u = o.usage;
  const today = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(now);
  const usage: Array<[string, WeekPair, (string | undefined)?]> = [
    ['WORKOUTS LOGGED', u.workouts],
    ['MEALS', u.meals],
    ['METRICS', u.metrics, u.metrics.apple_health_this_week > 0 ? `${u.metrics.apple_health_this_week} from Apple Health` : undefined],
    ['NEW CONNECTIONS', u.new_connections],
    ['POSTS', u.posts],
    ['MESSAGES', u.messages],
  ];

  return (
    <>
      <PageHeader title="Overview" subtitle={`${today}${isProductionEnv(process.env.NEXT_PUBLIC_APP_ENV) ? '' : ' · staging'}`}>
        <div className={styles.headerTools}>
          <TestToggle on={showTest} href={testToggleHref('/overview', sp, showTest)} />
          <PeopleSearch people={people} />
        </div>
      </PageHeader>

      <SovaStoppedBanner usage={sovaUsage} />
      <HealthBanner run={run} />

      <HealthCard run={run} stale={healthIsStale(run, now)} canRun={roleAtLeast(admin.role, 'support')} />

      {isOwner ? <Panel title="Billing">
        <p className={styles.panelNote}>Coach workspaces by plan. Billing is not switched on yet, so nobody is charged.</p>
        <div className={styles.planCounts}>
          {counts.byPlan.map((p) => <Stat key={p.label} label={p.label} value={p.count} note={p.count === 1 ? 'coach' : 'coaches'} />)}
        </div>
        <div className={styles.usageStats}>
          <Stat label="Trials active" value={counts.trialsActive} note="not ended yet" />
          <Stat label="Trials ending in 3 days" value={counts.trialsEnding - counts.trialsEnded} note="not ended yet" />
          <Stat label="Trials already ended" value={counts.trialsEnded} note="still marked as trial" />
          <Stat label="Near limit" value={counts.nearLimit} note="80% or more of their client places used" />
          <Stat label="Over limit" value={counts.overLimit} note="more clients than their plan allows" />
          <Stat label="Paused clients" value={counts.pausedClients} note="in total" />
        </div>
        <Link href={showTest ? '/coaches?flag=near_limit&test=1' : '/coaches?flag=near_limit'} className={styles.rowLink}>See coaches near their limit</Link>
      </Panel> : null}

      {isOwner ? <Panel title="Revenue · after payments go live">
        {payments.data.length === 0 ? (
          <p className={styles.empty}>No payments yet. Monthly revenue, payments and failed payments show here once payments go live.</p>
        ) : (
          <div className={styles.usageStats}>
            {money.received.length === 0 ? <Stat label="Received" value={0} note="last 30 days" /> : null}
            {money.received.map((r) => (
              <div key={r.currency} className={styles.stat}>
                <span className={styles.statLabel}>Received ({r.currency})</span>
                <span className={styles.statValue}>{moneyLabel(r.minor, r.currency)}</span>
                <span className={styles.statNote}>last 30 days, before fees</span>
              </div>
            ))}
            <Stat label="Payments" value={money.payments} note="last 30 days" />
            <Stat label="Failed payments" value={money.failed} note="last 30 days" />
          </div>
        )}
      </Panel> : null}

      <div className={styles.gridGrowth}>
        <Panel title="Growth · this week">
          <div className={styles.growthTiles}>
            <KpiTile label="NEW COACHES" value={g.new_coaches.this_week} note={weekTrend(g.new_coaches)} />
            <KpiTile label="CLIENTS ADDED" value={g.clients_added.this_week} note={weekTrend(g.clients_added)} />
            <KpiTile
              label="INVITES"
              value={<>{g.invites_sent.this_week} <span className={styles.tileValueSmall}>sent · {g.invites_joined.this_week} joined</span></>}
              note={`last week ${g.invites_sent.last_week} · ${g.invites_joined.last_week}`}
            />
          </div>
        </Panel>

        <Panel title="Notifications">
          <div className={styles.healthList}>
            {health.map((h) => (
              <div key={h.tag} className={styles.healthItem}>
                <Pill tone="tape">{h.tag}</Pill>
                <span className={styles.healthText}>
                  <span className={styles.healthMain}>{h.main}</span>
                  <span className={styles.healthSub}>{h.sub}</span>
                </span>
              </div>
            ))}
            {notificationsOk ? <div className={styles.healthOk}>Notifications and errors: all good</div> : null}
            {!notificationsOk && health.length === 0 ? <div className={styles.healthOk}>A notification check needs attention: see Daily check above.</div> : null}
          </div>
        </Panel>
      </div>

      <Panel title="What people did this week">
        <div className={styles.usageStats}>
          {usage.map(([label, pair, note]) => (
            <Stat key={label} label={label} value={pair.this_week} note={note ?? weekTrend(pair, true)} />
          ))}
        </div>
      </Panel>

      <Panel title={`Coaches · ${new Set(coaches.map((c) => c.user_id)).size}`}>
        {coaches.length === 0 ? (
          <p className={styles.empty}>No coaches yet. Add one on the Coaches page.</p>
        ) : (
          <>
            <div className={`${styles.tableWrap} ${styles.coachTable}`}>
              <table className={styles.table}>
                <thead>
                  <tr><th>COACH</th><th>LAST ACTIVE</th><th>THIS WEEK</th><th>CLIENTS</th>{isOwner ? <th>PLAN</th> : null}<th>HEALTH</th></tr>
                </thead>
                <tbody>
                  {coaches.map((c) => {
                    const h = coachHealth(c.health);
                    return (
                      <tr key={`${c.user_id}-${c.workspace_id}`}>
                        <td>
                          <Link href={`/coaches/${c.user_id}`} className={styles.rowLink}>{nameOr(c.name)}</Link>
                          <span className={styles.cellNote}>{c.workspace_name}</span>
                        </td>
                        <td><LocalTime iso={c.last_active} kind="ago" /></td>
                        <td>{coachWeekLabel(c)}</td>
                        <td>{clientsCell(c.workspace_id, c.clients)}</td>
                        {isOwner ? <td>{planCell(c.workspace_id)}</td> : null}
                        <td><Pill tone={h.tone}>{h.label}</Pill></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className={styles.coachCards}>
              {coaches.map((c) => {
                const h = coachHealth(c.health);
                return (
                  <div key={`${c.user_id}-${c.workspace_id}`} className={styles.coachCard}>
                    <div className={styles.coachCardHead}>
                      <span>
                        <Link href={`/coaches/${c.user_id}`} className={styles.rowLink}>{nameOr(c.name)}</Link>
                        <span className={styles.cellNote}>{c.workspace_name}</span>
                      </span>
                      <Pill tone={h.tone}>{h.label}</Pill>
                    </div>
                    <div className={styles.coachLine}>
                      <span className={styles.coachKey}>Last active</span>
                      <span className={styles.coachValue}><LocalTime iso={c.last_active} kind="ago" /></span>
                    </div>
                    <div className={styles.coachLineStack}>
                      <span className={styles.coachKey}>This week</span>
                      <span className={styles.coachValue}>{coachWeekLabel(c)}</span>
                    </div>
                    <div className={styles.coachLine}>
                      <span className={styles.coachKey}>Clients</span>
                      <span className={styles.coachValue}>{clientsCell(c.workspace_id, c.clients)}</span>
                    </div>
                    {isOwner ? (
                      <div className={styles.coachLine}>
                        <span className={styles.coachKey}>Plan</span>
                        <span className={styles.coachValue}>{planCell(c.workspace_id)}</span>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {coaches.length > 5 ? <Link href="/coaches" className={`${styles.rowLink} ${styles.seeAll}`}>See all {coaches.length} coaches</Link> : null}
            </div>
          </>
        )}
      </Panel>
    </>
  );
}
