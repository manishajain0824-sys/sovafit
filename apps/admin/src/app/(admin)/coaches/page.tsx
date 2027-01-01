import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/admin.module.css';
import { BillingFlags, FlagFilter } from '@/components/billing-flags';
import { ActionStatus } from '@/components/confirm-dialog';
import { LocalTime } from '@/components/local-time';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { PeopleSearch } from '@/components/people-search';
import { Pill } from '@/components/pill';
import { SovaNote } from '@/components/sova-note';
import { loadSovaUsage } from '@/components/sova-stopped';
import { SovaSwitch } from '@/components/sova-switch';
import usageStyles from '@/components/sova-usage.module.css';
import sovaStyles from '@/components/sova.module.css';
import { TestToggle } from '@/components/test-toggle';
import { requireAdmin } from '@/lib/admin';
import { nameOr } from '@/lib/admin-data';
import { coachHealth, coachWeekLabel } from '@/lib/coach-health';
import { billingFlags, parseFlag, planLabel, planNote, seatsLabel, seatsNote, withParam } from '@/lib/billing';
import { loadBillingByWorkspace } from '@/lib/billing-data';
import { plural } from '@/lib/format';
import { showTestAccounts, testToggleHref } from '@/lib/owner-overview';
import { loadPeople } from '@/lib/people';
import { sovaBlocked, sovaCoachCount, sovaKey, sovaOnKeys } from '@/lib/sova';
import { coachTodayLabel } from '@/lib/sova-usage';
import { createServerSupabase } from '@/lib/supabase/server';
import { AddCoachForm } from './add-coach-form';
import { DeleteCoachButton } from './delete-coach';

export const metadata: Metadata = { title: 'Coaches' };

export default async function CoachesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const showTest = showTestAccounts(sp.test);
  // Adding and deleting coaches is for owners only (the database and the admin-coach function refuse anyone else).
  const isOwner = admin.role === 'owner';
  const supabase = await createServerSupabase();
  const flag = isOwner ? parseFlag(sp.flag) : null; // billing flags are owner-only
  const now = new Date();
  const [coaches, people, billing, sovaList, switchLive, sovaUsage] = await Promise.all([
    supabase.rpc('admin_coaches'),
    loadPeople(),
    loadBillingByWorkspace(supabase, admin.role),
    isOwner ? supabase.rpc('admin_assistant_access_list') : null,
    isOwner ? supabase.rpc('admin_assistant_client_switch_live') : null,
    // Today's uses under each switch (drawing admin-usage-v2). Left out if it can't be read.
    isOwner ? loadSovaUsage(supabase) : null,
  ]);
  const usesToday = new Map((sovaUsage?.coaches ?? []).map((u) => [u.coach_id, u.today]));
  if (coaches.error) throw new Error(`Could not load coaches: ${coaches.error.message}`);
  // Test workspaces stay hidden unless "Show test accounts" is on; ?flag= keeps only coaches with that flag.
  const rows = coaches.data
    .filter((c) => showTest || !c.is_test)
    .filter((c) => {
      if (!flag) return true;
      const b = billing.get(c.workspace_id);
      return b ? billingFlags(b, now).includes(flag) : false;
    });
  const count = new Set(rows.map((c) => c.user_id)).size;
  // The Sova column is for owner admins (only they can change it). Left out, not guessed, if it can't be read.
  const sovaError = sovaList?.error ?? switchLive?.error;
  if (sovaError) console.error('coaches: could not load Sova access', sovaError.code ?? '');
  const sova = sovaList && switchLive && !sovaError ? { on: sovaOnKeys(sovaList.data ?? []), live: switchLive.data === true } : null;

  return (
    <>
      <PageHeader title="Coaches" subtitle={`${plural(count, 'coach', 'coaches')}${flag ? ' with this flag' : ''}${sova ? ` · Sova on for ${sovaCoachCount(rows, sova.on)}` : ''} · client places count active clients and open invites`}>
        <div className={styles.headerTools}>
          <TestToggle on={showTest} href={testToggleHref('/coaches', sp, showTest)} />
          <PeopleSearch people={people} />
        </div>
      </PageHeader>
      <ActionStatus>
      {sova && !sova.live ? <SovaNote>Their off switch isn’t live, so Sova can only be turned on for test accounts.</SovaNote> : null}
      {isOwner ? (
        <Panel title="Add a coach">
          <AddCoachForm />
        </Panel>
      ) : null}
      {isOwner ? <FlagFilter selected={flag} hrefFor={(f) => withParam('/coaches', sp, 'flag', f)} /> : null}
      <div className={`${styles.panel} ${sova && rows.length > 0 ? sovaStyles.cardsPanel : ''}`}>
        {rows.length === 0 ? (
          <p className={styles.empty}>{flag ? 'No coaches with this flag. Clear the filter to see everyone.' : 'No coaches yet. Add the first one above.'}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={`${styles.table} ${styles.stacked} ${sova ? sovaStyles.cards : ''}`}>
              <thead>
                <tr><th>COACH</th>{isOwner ? <th>PLAN</th> : null}<th>CLIENTS</th>{isOwner ? <th>FLAGS</th> : null}<th>LAST ACTIVE</th><th>THIS WEEK</th><th>HEALTH</th>{sova ? <th>SOVA</th> : null}{isOwner ? <th><span className="visually-hidden">Actions</span></th> : null}</tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const health = coachHealth(c.health);
                  const b = billing.get(c.workspace_id);
                  const note = b ? seatsNote(b) : '';
                  const sovaOn = sova?.on.has(sovaKey(c.workspace_id, c.user_id)) ?? false;
                  return (
                    <tr key={`${c.user_id}-${c.workspace_id}`}>
                      <td>
                        <Link href={`/coaches/${c.user_id}`} className={styles.rowLink}>{nameOr(c.name)}</Link>
                        <span className={styles.cellNote}>
                          {c.workspace_name} · since <LocalTime iso={c.created_at} kind="date" />
                          {c.is_test ? ' · test account' : ''}
                        </span>
                      </td>
                      {isOwner ? (
                        <td data-label="Plan">
                          {b ? planLabel(b) : '—'}
                          {b ? <span className={styles.cellNote}>{planNote(b)}</span> : null}
                        </td>
                      ) : null}
                      <td data-label="Clients">
                        {b ? seatsLabel(b) : c.clients}
                        {note ? <span className={styles.cellNote}>{note}</span> : null}
                      </td>
                      {isOwner ? <td data-label="Flags">{b ? <BillingFlags row={b} now={now} /> : null}</td> : null}
                      <td data-label="Last active"><LocalTime iso={c.last_active} kind="ago" /></td>
                      <td data-label="This week">{coachWeekLabel(c)}</td>
                      <td data-label="Health"><Pill tone={health.tone}>{health.label}</Pill></td>
                      {sova ? (
                        <td data-label="Sova" className={sovaStyles.sovaCell}>
                          <SovaSwitch
                            key={String(sovaOn)}
                            workspaceId={c.workspace_id}
                            coachId={c.user_id}
                            coachName={c.name}
                            on={sovaOn}
                            blocked={sovaBlocked({ on: sovaOn, isTest: c.is_test, switchLive: sova.live })}
                          />
                          {sovaUsage ? <SovaUsesToday on={sovaOn} today={usesToday.get(c.user_id) ?? 0} limit={sovaUsage.limits.coach_day} /> : null}
                        </td>
                      ) : null}
                      {isOwner ? (
                        <td>
                          {c.role === 'owner' ? <DeleteCoachButton workspaceId={c.workspace_id} workspaceName={c.workspace_name} /> : null}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </ActionStatus>
    </>
  );
}

/** Under the Sova switch: today's uses (UTC day), linking to Sova use; "—" when Sova is off. No money on this page. */
function SovaUsesToday({ on, today, limit }: { on: boolean; today: number; limit: number }) {
  if (!on) return <span className={usageStyles.usesNote}>—</span>;
  const label = coachTodayLabel(today, limit);
  return (
    <>
      <Link href="/sova-use" className={usageStyles.usesLink}>{label.text}</Link>
      {label.atLimit ? <span className={usageStyles.usesNote}>daily limit reached</span> : null}
    </>
  );
}
