import Link from 'next/link';
import type { ReactNode } from 'react';
import { nameOr } from '@/lib/admin-data';
import { limitLabel, marketLabel, moneyLabel, planLabel, seatsNote, statusLabel, type BillingRow } from '@/lib/billing';
import styles from './admin.module.css';
import { BillingFlags } from './billing-flags';
import { LocalTime } from './local-time';
import { Panel } from './panel';

export type PausedClient = { user_id: string; name: string; paused_at: string };
export type CardPayment = { id: string; paid_at: string | null; created_at: string; amount_minor: number; currency: string; status: string; method: string | null };

function Fact({ label, children, note }: { label: string; children: ReactNode; note?: string | undefined }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {children}
        {note ? <span className={styles.cellNote}>{note}</span> : null}
      </dd>
    </div>
  );
}

function trialFact(row: BillingRow) {
  if (row.trial_ends_at) return <LocalTime iso={row.trial_ends_at} kind="date" />;
  return row.status === 'trialing' ? 'Starts when billing goes live' : '—';
}

function compFact(row: BillingRow) {
  if (row.status !== 'comped') return 'Not comped';
  return (
    <>
      Free access{row.comp_reason ? ` · ${row.comp_reason}` : ''} · {row.comp_until ? <>until <LocalTime iso={row.comp_until} kind="date" /></> : 'no end date'}
    </>
  );
}

/** Coach page "Billing · <workspace>": the workspace's plan, limit, seats, trial, comp, market and paused clients. */
export function BillingCard({ workspaceName, row, paused, payments, now }: {
  workspaceName: string;
  row: BillingRow | undefined;
  paused: PausedClient[];
  payments: CardPayment[];
  now: Date;
}) {
  const title = `Billing · ${workspaceName}`;
  if (!row) {
    return (
      <Panel title={title}>
        <p className={styles.empty}>No billing details for this workspace.</p>
      </Panel>
    );
  }
  const pending = row.pending_tier_code && row.pending_tier_code !== row.tier_code ? `Changes to ${planLabel({ status: 'active', tier_code: row.pending_tier_code })} at the end of the period` : undefined;
  return (
    <Panel title={title}>
      <BillingFlags row={row} now={now} />
      <dl className={styles.facts}>
        <Fact label="Plan" note={pending}>{planLabel(row)}</Fact>
        <Fact label="Status" note={row.cancel_at_period_end ? 'Cancels at the end of the period' : undefined}>{statusLabel(row.status)}</Fact>
        <Fact label="Market" note={row.market_flag ?? undefined}>{marketLabel(row.market)}</Fact>
        <Fact label="Client limit">{limitLabel(row.client_limit)}{row.client_limit_override !== null ? ' (custom)' : ''}</Fact>
        <Fact label="Seats in use" note={[`${row.active_clients} active`, seatsNote(row)].filter(Boolean).join(' · ')}>
          {row.client_limit === null ? row.seats_in_use : `${row.seats_in_use} of ${row.client_limit}`}
        </Fact>
        <Fact label="Trial ends">{trialFact(row)}</Fact>
        <Fact label="Free access">{compFact(row)}</Fact>
        <Fact label="Next renewal">{row.current_period_end ? <LocalTime iso={row.current_period_end} kind="date" /> : '—'}</Fact>
      </dl>
      <h3 className={styles.subTitle}>Paused clients</h3>
      {paused.length === 0 ? (
        <p className={styles.empty}>No paused clients.</p>
      ) : (
        <ul className={styles.lines}>
          {paused.map((p) => (
            <li key={p.user_id}>
              <Link href={`/clients/${p.user_id}`} className={styles.rowLink}>{nameOr(p.name)}</Link>{' '}
              <span className={styles.muted}>· paused <LocalTime iso={p.paused_at} kind="date" /></span>
            </li>
          ))}
        </ul>
      )}
      <h3 className={styles.subTitle}>Payments</h3>
      {payments.length === 0 ? (
        <p className={styles.empty}>No payments yet. They show here after payments go live.</p>
      ) : (
        <ul className={styles.lines}>
          {payments.map((p) => (
            <li key={p.id}>
              {moneyLabel(p.amount_minor, p.currency)} <span className={styles.muted}>· {p.status}{p.method ? ` · ${p.method}` : ''} · <LocalTime iso={p.paid_at ?? p.created_at} kind="date" /></span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
