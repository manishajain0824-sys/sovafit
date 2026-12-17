'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Card, Note, SampleBadge } from '@/components/ds';
import styles from '@/components/ds/ds.module.css';

/** Made up until the to-do list is built (plan 3.3): the choices work on screen but are not saved. */
const SAMPLE = [
  { title: 'A coach has been quiet for 14 days', note: 'Say hello before they drift away.', link: { href: '/coaches', label: 'Open coaches' } },
  { title: 'A free-access period ends in 5 days', note: 'Decide whether to extend it.', link: { href: '/coaches', label: 'Open coaches' } },
  { title: 'An invite has been waiting 3 days', note: 'Resend it from Activity, or ask the coach to.', link: { href: '/logs?tab=invites', label: 'Open invites' } },
];

export function NeedsYou({ canAct }: { canAct: boolean }) {
  const [gone, setGone] = useState<Record<string, 'Done' | 'Snoozed'>>({});
  const open = SAMPLE.filter((i) => !gone[i.title]);
  return (
    <Card title={`Needs you (${open.length})`}>
      <SampleBadge />
      {open.length === 0 ? <Note>Nothing needs you. New items appear here when something wants a decision.</Note> : null}
      <ul className={styles.items}>
        {open.map((i) => (
          <li key={i.title} className={styles.item}>
            <span className={styles.itemTitle}>{i.title}</span>
            <span className={styles.note}>{i.note}</span>
            <span className={styles.actions}>
              <Link href={i.link.href} className={styles.smallButton}>{i.link.label}</Link>
              {canAct ? (
                <>
                  <button type="button" className={styles.smallButton} aria-label={`Done: ${i.title}`} onClick={() => setGone({ ...gone, [i.title]: 'Done' })}>Done</button>
                  <button type="button" className={styles.smallButton} aria-label={`Snooze: ${i.title}`} onClick={() => setGone({ ...gone, [i.title]: 'Snoozed' })}>Snooze</button>
                </>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      <Note>{canAct ? 'The real list is not built yet, so Done and Snooze are not saved.' : 'Only owners and support can act on these.'}</Note>
    </Card>
  );
}
