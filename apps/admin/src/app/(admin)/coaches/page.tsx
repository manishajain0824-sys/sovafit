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
import { TestToggle } from '@/components/test-toggle';
import { requireAdmin } from '@/lib/admin';
import { nameOr } from '@/lib/admin-data';
import { coachHealth, coachWeekLabel } from '@/lib/coach-health';
import { billingFlags, parseFlag, planLabel, planNote, seatsLabel, seatsNote, withParam } from '@/lib/billing';
import { loadBillingByWorkspace } from '@/lib/billing-data';
import { plural } from '@/lib/format';
import { showTestAccounts, testToggleHref } from '@/lib/owner-overview';
import { loadPeople } from '@/lib/people';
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
  const [coaches, people, billing] = await Promise.all([supabase.rpc('admin_coaches'), loadPeople(), loadBillingByWorkspace(supabase, admin.role)]);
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

  return (
    <>
      <PageHeader title="Coaches" subtitle={`${plural(count, 'coach', 'coaches')}${flag ? ' with this flag' : ''} · client places count active clients and open invites`}>
        <div className={styles.headerTools}>
          <TestToggle on={showTest} href={testToggleHref('/coaches', sp, showTest)} />
          <PeopleSearch people={people} />
        </div>
      </PageHeader>
      <ActionStatus>
      {isOwner ? (
        <Panel title="Add a coach">
          <AddCoachForm />
        </Panel>
      ) : null}
      {isOwner ? <FlagFilter selected={flag} hrefFor={(f) => withParam('/coaches', sp, 'flag', f)} /> : null}
      <div className={styles.panel}>
        {rows.length === 0 ? (
          <p className={styles.empty}>{flag ? 'No coaches with this flag. Clear the filter to see everyone.' : 'No coaches yet. Add the first one above.'}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={`${styles.table} ${styles.stacked}`}>
              <thead>
                <tr><th>COACH</th>{isOwner ? <th>PLAN</th> : null}<th>CLIENTS</th>{isOwner ? <th>FLAGS</th> : null}<th>LAST ACTIVE</th><th>THIS WEEK</th><th>HEALTH</th>{isOwner ? <th><span className="visually-hidden">Actions</span></th> : null}</tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const health = coachHealth(c.health);
                  const b = billing.get(c.workspace_id);
                  const note = b ? seatsNote(b) : '';
                  return (
                    <tr key={`${c.user_id}-${c.workspace_id}`}>
                      <td>
                        <Link href={`/coaches/${c.user_id}`} className={styles.rowLink}>{nameOr(c.name)}</Link>
                        <span className={styles.cellNote}>
                          {c.workspace_name} · since <LocalTime iso={c.created_at} kind="date" />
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
