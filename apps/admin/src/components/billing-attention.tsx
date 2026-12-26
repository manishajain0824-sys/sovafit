'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { keepPlaces, rowKey, type BillingListRow } from '@/lib/billing-list';
import styles from './admin.module.css';
import { AlertBox, BillingRow, showMessage } from './billing-row';
import { ActionStatus, useActionStatus } from './confirm-dialog';
import { Pill } from './pill';

/** "Needs attention" at the top of the Billing log page (admin_billing_list). `rows` null: the list didn't load. */
export function BillingAttention({ rows }: { rows: BillingListRow[] | null }) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  // The ✓ line is at the top of the panel, on a phone often far above the button that was pressed.
  const showDone = useCallback(() => showMessage(panel.current?.querySelector('[role="status"]')), []);
  return (
    <section ref={panel} className={styles.panel} aria-labelledby={titleId}>
      <div className={styles.attHead}>
        <h2 id={titleId} className={styles.panelTitle}>Needs attention</h2>
        {rows?.length ? <Pill>{String(rows.length)}</Pill> : null}
      </div>
      {rows ? (
        <>
          <p className={styles.panelNote}>
            We check with Razorpay once a day, about 25 of each kind.
            {rows.length ? ' Press “Check with Razorpay” to ask now. Nothing here changes anything at Razorpay: cancel and refund in the Razorpay dashboard.' : ''}
          </p>
          <ActionStatus><Rows rows={rows} onDone={showDone} /></ActionStatus>
        </>
      ) : (
        <AlertBox>We couldn’t load this list. Reload the page to try again.</AlertBox>
      )}
    </section>
  );
}

function Rows({ rows, onDone }: { rows: BillingListRow[]; onDone: () => void }) {
  // Counted here so the effect runs once the ✓ line is on the page: a frame after the press it may not be yet.
  const [done, setDone] = useState(0);
  useEffect(() => {
    if (done) onDone();
  }, [done, onDone]);
  const router = useRouter();
  const report = useActionStatus();
  // A check can change a row's kind, and with it its place in the database's order: rows stay where the admin saw them.
  const [seen] = useState(() => rows.map(rowKey));
  if (rows.length === 0) return <p className={styles.empty}>Nothing needs you.</p>;
  return (
    <div>
      {keepPlaces(seen, rows).map((row) => (
        <BillingRow
          key={rowKey(row)}
          row={row}
          onStart={() => report?.('')}
          onDone={(message, tick) => {
            report?.(message, tick);
            setDone((n) => n + 1);
            router.refresh();
          }}
        />
      ))}
    </div>
  );
}
