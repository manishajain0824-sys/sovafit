'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { ErrorCode } from '@caltracker/shared';
import { Button, ErrorText } from '@/components/ui';
import { toggleChoice, type ChooseClient } from '@/lib/choose-active';
import { chooseActiveClients } from './actions';
import styles from './choose-active.module.css';

export type ChooseRow = ChooseClient & { lastLabel: string; initials: string };

/** The list of clients with a tick each (at most `max`), and one button: "Keep N active". */
/**
 * Exactly `required` clients must be chosen (min(seats free for clients, clients)): choosing fewer would be undone by
 * the next rebalance, which gives every free seat to a paused client (choose_active_clients refuses it too).
 */
export function ChooseForm({ rows, max, initial, nextChange }: { rows: ChooseRow[]; max: number; initial: string[]; nextChange: string }) {
  const required = Math.min(max, rows.length);
  const router = useRouter();
  const [chosen, setChosen] = useState<string[]>(initial);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const full = chosen.length >= max;

  const save = () =>
    start(async () => {
      setError(null);
      const r = await chooseActiveClients(chosen);
      if (!r.ok) {
        setError(r.code);
        return;
      }
      setSaved(true);
      router.refresh();
    });

  return (
    <div className={styles.form}>
      <p className={styles.count} aria-live="polite" data-ph-safe="">
        <strong>{`${chosen.length} of ${required} chosen`}</strong>
        <span>Sorted by most recent activity</span>
      </p>
      <ul className={styles.list} aria-label="Clients">
        {rows.map((r) => {
          const on = chosen.includes(r.id);
          const blocked = !on && full;
          return (
            <li key={r.id}>
              <label className={styles.row} data-on={on ? '' : undefined} data-blocked={blocked ? '' : undefined}>
                <input
                  type="checkbox"
                  className={styles.check}
                  checked={on}
                  aria-disabled={blocked || undefined}
                  onChange={() => {
                    if (blocked) return;
                    setSaved(false);
                    setChosen((c) => toggleChoice(c, r.id, max));
                  }}
                />
                <span aria-hidden="true" className={styles.avatar}>
                  {r.initials}
                </span>
                <span className={styles.who}>
                  <span className={styles.name}>{r.name}</span>
                  <span className={styles.last}>{r.lastLabel}</span>
                </span>
                {r.paused ? <span className={styles.pausedNow}>Paused now</span> : null}
              </label>
            </li>
          );
        })}
      </ul>
      <p className={styles.hint}>
        Paused clients can&apos;t use the app until you make them active. Nothing is deleted. You can change who&apos;s
        active once every 30 days.
      </p>
      {error ? <ErrorText code={error} /> : null}
      {saved ? (
        <p role="status" className={styles.hint}>
          Saved. {`Your next change is on ${nextChange}.`}
        </p>
      ) : null}
      <div className={styles.actions}>
        <Button
          onClick={save}
          pending={pending}
          disabled={chosen.length !== required}
          disabledReason={chosen.length !== required ? `Choose ${required} ${required === 1 ? 'client' : 'clients'}` : undefined}
          phSafe
        >
          {`Keep ${chosen.length} active`}
        </Button>
        <span className={styles.hint}>{`After this, your next change is on ${nextChange}.`}</span>
      </div>
    </div>
  );
}
