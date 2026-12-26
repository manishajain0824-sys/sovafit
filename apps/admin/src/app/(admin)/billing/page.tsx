import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/admin.module.css';
import { LocalTime } from '@/components/local-time';
import { PageHeader } from '@/components/page-header';
import { Pill } from '@/components/pill';
import { TestToggle } from '@/components/test-toggle';
import { Button } from '@/components/ui';
import { requireAdmin } from '@/lib/admin';
import { UUID } from '@/lib/actions-shared';
import { eventResult } from '@/lib/billing';
import { showTestAccounts, testToggleHref } from '@/lib/owner-overview';
import { createServerSupabase } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Billing log' };

const one = (v: string | string[] | undefined) => (typeof v === 'string' && v !== '' ? v : null);

/** Billing events (webhooks as received), newest first, by coach workspace and type, with a CSV download. */
export default async function BillingLogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin('owner');
  const sp = await searchParams;
  const wsParam = one(sp.ws);
  const ws = wsParam && UUID.test(wsParam) ? wsParam : null;
  const type = one(sp.type);
  const showTest = showTestAccounts(sp.test);
  const flaggedOnly = one(sp.flagged) === '1';
  const supabase = await createServerSupabase();
  const [events, types, coaches, attention] = await Promise.all([
    supabase.rpc('admin_billing_events', { ...(ws ? { p_ws: ws } : {}), ...(type ? { p_type: type } : {}), p_limit: 200, p_show_test: showTest, p_flagged_only: flaggedOnly }),
    supabase.rpc('admin_billing_event_types'),
    supabase.rpc('admin_coaches'),
    supabase.rpc('admin_billing_attention', { p_limit: 50 }),
  ]);
  if (events.error) throw new Error(`Could not load billing events: ${events.error.message}`);
  if (types.error) throw new Error(`Could not load event types: ${types.error.message}`);
  if (attention.error) throw new Error(`Could not load events needing attention: ${attention.error.message}`);
  if (coaches.error) throw new Error(`Could not load coaches: ${coaches.error.message}`);

  // One option per workspace; the owner is who "Coach" links to.
  const workspaces = new Map<string, { name: string; ownerId: string | null; isTest: boolean }>();
  for (const c of coaches.data) {
    const known = workspaces.get(c.workspace_id);
    if (!known || (c.role === 'owner' && !known.ownerId)) {
      workspaces.set(c.workspace_id, { name: c.workspace_name, ownerId: c.role === 'owner' ? c.user_id : known?.ownerId ?? null, isTest: c.is_test });
    }
  }
  // Test workspaces only with "Show test accounts" on (the selected one always stays listed).
  const options = [...workspaces].filter(([id, w]) => showTest || !w.isTest || id === ws).sort((a, b) => a[1].name.localeCompare(b[1].name));

  return (
    <>
      <PageHeader title="Billing log" subtitle="Payment events from Razorpay, newest first. Empty until payments go live.">
        <div className={styles.headerTools}>
          <TestToggle on={showTest} href={testToggleHref('/billing', sp, showTest)} />
        </div>
      </PageHeader>
      {attention.data.length > 0 ? (
        <div className={styles.panel} data-testid="billing-attention">
          <p className={styles.cellNote}>Needs attention: events that died after 10 tries, and flagged events of the last 30 days.</p>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>WHEN</th><th>COACH</th><th>TYPE</th><th>FLAG</th><th>TRIES</th><th>ERROR</th></tr>
              </thead>
              <tbody>
                {attention.data.map((e) => (
                  <tr key={e.id}>
                    <td><LocalTime iso={e.received_at} kind="datetime" /></td>
                    <td>{e.workspace_name ?? 'No workspace'}</td>
                    <td>{e.event_type}<span className={styles.cellNote}>{e.razorpay_event_id}</span></td>
                    <td>{e.flag ?? (e.processed_at ? '' : 'not processed')}</td>
                    <td>{e.attempts}</td>
                    <td>{e.error ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      <div className={styles.filterForm}>
        <form method="get" action="/billing" className={styles.filterForm}>
          {showTest ? <input type="hidden" name="test" value="1" /> : null}
          <label className={styles.filterField}>
            Coach
            <select name="ws" defaultValue={ws ?? ''} className={styles.filterSelect}>
              <option value="">All coaches</option>
              {options.map(([id, w]) => <option key={id} value={id}>{w.name}{w.isTest ? ' (test)' : ''}</option>)}
            </select>
          </label>
          <label className={styles.filterField}>
            Type
            <select name="type" defaultValue={type ?? ''} className={styles.filterSelect}>
              <option value="">All types</option>
              {types.data.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className={styles.filterField}>
            <span>Flagged only</span>
            <input type="checkbox" name="flagged" value="1" defaultChecked={flaggedOnly} />
          </label>
          <Button type="submit" variant="secondary">Show</Button>
        </form>
        {/* A POST (it writes an audit row), with the filters shown above. */}
        <form method="post" action="/billing/export">
          {ws ? <input type="hidden" name="ws" value={ws} /> : null}
          {type ? <input type="hidden" name="type" value={type} /> : null}
          {showTest ? <input type="hidden" name="test" value="1" /> : null}
          {flaggedOnly ? <input type="hidden" name="flagged" value="1" /> : null}
          <Button type="submit" variant="secondary">Download CSV</Button>
        </form>
      </div>

      <div className={styles.panel}>
        {events.data.length === 0 ? (
          <p className={styles.empty}>{ws || type ? 'No billing events match these filters.' : 'No billing events yet. They appear here once payments go live.'}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>WHEN</th><th>COACH</th><th>TYPE</th><th>RESULT</th><th>FLAG</th><th>TRIES</th><th>ERROR</th></tr>
              </thead>
              <tbody>
                {events.data.map((e) => {
                  const result = eventResult(e);
                  const owner = e.workspace_id ? workspaces.get(e.workspace_id)?.ownerId : null;
                  const name = e.workspace_name ?? 'No workspace';
                  return (
                    <tr key={e.id}>
                      <td><LocalTime iso={e.received_at} kind="datetime" /></td>
                      <td>{owner ? <Link href={`/coaches/${owner}`} className={styles.rowLink}>{name}</Link> : name}</td>
                      <td>{e.event_type}<span className={styles.cellNote}>{e.razorpay_event_id}</span></td>
                      <td><Pill tone={result.tone}>{result.label}</Pill></td>
                      <td>{e.flag ?? ''}</td>
                      <td>{e.attempts}</td>
                      <td>{e.error ?? ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
