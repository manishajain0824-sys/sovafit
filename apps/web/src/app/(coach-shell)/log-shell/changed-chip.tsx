'use client';

import { useId, useState } from 'react';
import { planChangeChip, type PlanChangeDescription } from '@caltracker/shared';
import { Chip } from '@/components/ui';
import styles from './log.module.css';

/**
 * The "Changed" tag on a finished workout (head coach feedback, 8 Dec): it says which change ("Changed · Skipped Hip
 * CARS"). With more than one it names the first ("· +2 more") and opens the whole list under the tags, worded as the
 * client's phone words it (describePlanChanges). Sits inside the tag row: the list takes a row of its own.
 */
export function ChangedChip({ changes }: { changes: PlanChangeDescription }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const label = planChangeChip(changes);
  if (!label) return null;
  if (changes.count === 1) {
    return (
      <Chip tone="warning" wrap>
        Changed · {label}
      </Chip>
    );
  }
  return (
    <>
      <Chip tone="warning" wrap className={styles.changedChip}>
        <button type="button" className={styles.changedToggle} aria-expanded={open} aria-controls={listId} onClick={() => setOpen((v) => !v)}>
          Changed · {label}
          <svg className={styles.changedChevron} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M6 9.5l6 6 6-6" />
          </svg>
        </button>
      </Chip>
      {open ? (
        <div id={listId} className={styles.changedPanel}>
          <p className={styles.changedHeadline}>{changes.headline}</p>
          <ul className={styles.changedList}>
            {changes.items.map((c, i) => (
              <li key={i}>
                <strong>{c.verb}</strong> {c.text}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}
