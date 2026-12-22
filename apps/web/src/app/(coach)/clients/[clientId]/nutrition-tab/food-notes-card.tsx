'use client';

import { useEffect } from 'react';
import { Card, ErrorText } from '@/components/ui';
import { foodNotesCard } from '@/lib/food-notes-view';
import type { FoodNotesData } from '@/lib/nutrition';
import { markFoodNotesSeen } from './food-notes-actions';
import styles from './nutrition.module.css';

const short = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/**
 * Client profile > Nutrition: the client's real Food notes answers, read only (mockup board section 3). Client text is
 * rendered as React text only. Opening it marks the notes seen for the workspace's coaches.
 */
export function FoodNotesCard({ clientId, firstName, notes, readOnly, loadFailed = false }: { clientId: string; firstName: string; notes: FoodNotesData | null; readOnly: boolean; loadFailed?: boolean }) {
  const unseen = notes !== null && !notes.seen;
  useEffect(() => {
    if (unseen && !readOnly) void markFoodNotesSeen(clientId, notes?.updatedAt).catch(() => undefined);
  }, [unseen, readOnly, clientId, notes?.updatedAt]);
  const name = firstName || 'The client';

  return (
    <Card className={styles.card}>
      <div id="food-notes" className={styles.anchor}>
        <h2 className={styles.heading}>Food notes</h2>
      </div>
      {loadFailed ? (
        <ErrorText code="food_notes_load_failed">Couldn&apos;t load the food notes. Reload the page to try again.</ErrorText>
      ) : !notes ? (
        <p className={styles.muted}>{name} has not sent food notes yet. They can from the app: Food › Food notes.</p>
      ) : (
        <>
          <p className={styles.muted}>Updated {short(notes.updatedAt)}{readOnly ? '' : ' · opened by you now'}</p>
          <dl className={styles.notes}>
            {foodNotesCard(notes.row).map((l) => (
              <div key={l.label} className={styles.noteRow}>
                <dt className={styles.hd}>{l.label}</dt>
                <dd className={styles.noteVal}>
                  {l.items.length + l.own.length === 0 ? '—' : null}
                  {l.items.length > 0 ? l.items.join(', ') : null}
                  {l.own.length > 0 ? (
                    <>
                      {l.items.length > 0 ? ', ' : ''}
                      {l.own.join(', ')} <span className={styles.muted}>(own words)</span>
                    </>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
          <p className={styles.muted}>
            What {name} sent from the app (Food › Food notes). Read only: the answers never change a plan on their own.
          </p>
        </>
      )}
    </Card>
  );
}
