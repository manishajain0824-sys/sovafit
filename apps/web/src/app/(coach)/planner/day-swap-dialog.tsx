'use client';

import { useId, useState } from 'react';
import { AdaptiveDialog, Button } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { TODAY_SWAP_POLICY, todaySwapCheck, type TodayClients, type TodaySwapPolicy } from './day-swap';
import styles from './planner.module.css';

export type OtherDay = { day: number; label: string };

/**
 * "Swap Day N workout" (frame 8): a search over the Library and the other days of this week. A Library pick replaces
 * this card's workout with a program copy; another day trades the two days. Nothing saves here: the pick goes to the
 * Save bar. Under TODAY_SWAP_POLICY, an option touching a client's unlogged today warns (or is disabled, with why).
 */
export function DaySwapDialog({
  day,
  library,
  otherDays,
  today,
  busy = false,
  policy = TODAY_SWAP_POLICY,
  onPickLibrary,
  onPickDay,
  onClose,
}: {
  day: number;
  library: { id: string; name: string }[];
  otherDays: OtherDay[];
  /** Per day of the week, clients with it as their unlogged today; null while loading or unknown. */
  today: TodayClients | null;
  busy?: boolean;
  policy?: TodaySwapPolicy;
  /** `note`: the today warning shown for that option, if any (the Save bar repeats it). */
  onPickLibrary: (id: string, note: string | null) => void;
  onPickDay: (day: number, note: string | null) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const searchId = useId();
  const needle = q.trim().toLowerCase();
  const libraryShown = library.filter((w) => w.name.toLowerCase().includes(needle)).slice(0, 20);
  const daysShown = otherDays.filter((d) => d.label.toLowerCase().includes(needle));
  const known = today ?? {};
  const libraryCheck = todaySwapCheck(policy, [day], known);
  return (
    <AdaptiveDialog
      historyId="planner-day-swap"
      title={`Swap Day ${day} workout`}
      onClose={onClose}
      busy={busy}
      footer={
        <Button variant="secondary" onClick={onClose} aria-disabled={busy || undefined}>
          Cancel
        </Button>
      }
    >
      <div className={styles.swapPicker} aria-busy={busy || undefined}>
        <input
          id={searchId}
          type="search"
          className={styles.search}
          placeholder="Search workouts…"
          aria-label="Search workouts"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <h3 className={styles.swapHeading}>Library</h3>
        {libraryCheck.message ? <p className={cx(styles.swapToday, libraryCheck.disabled && styles.swapTodayBlock)}>{libraryCheck.message}</p> : null}
        <ul className={styles.swapList} aria-label="Library">
          {libraryShown.length === 0 ? <li className={styles.noMatch}>No workouts match.</li> : null}
          {libraryShown.map((w) => (
            <li key={w.id}>
              <button
                type="button"
                className={styles.swapOption}
                aria-disabled={busy || libraryCheck.disabled || undefined}
                onClick={() => !busy && !libraryCheck.disabled && onPickLibrary(w.id, libraryCheck.message)}
                data-ph-capture-attribute-label="planner_day_swap_library"
              >
                <span className={styles.choiceTitle}>{w.name}</span>
              </button>
            </li>
          ))}
        </ul>
        <h3 className={styles.swapHeading}>Other days this week</h3>
        <ul className={styles.swapList} aria-label="Other days this week">
          {daysShown.length === 0 ? <li className={styles.noMatch}>No days match.</li> : null}
          {daysShown.map((d) => {
            const check = todaySwapCheck(policy, [day, d.day], known);
            const noteId = `${searchId}-day-${d.day}`;
            return (
              <li key={d.day}>
                <button
                  type="button"
                  className={styles.swapOption}
                  aria-disabled={busy || check.disabled || undefined}
                  aria-describedby={check.message ? noteId : undefined}
                  onClick={() => !busy && !check.disabled && onPickDay(d.day, check.message)}
                  data-ph-capture-attribute-label="planner_day_swap_day"
                >
                  <span className={styles.choiceTitle}>{d.label}</span>
                  <span className={styles.choiceSub}>Swaps the two days around</span>
                </button>
                {check.message ? (
                  <p id={noteId} className={cx(styles.swapToday, check.disabled && styles.swapTodayBlock)}>
                    {check.message}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
        {busy ? <p className={styles.hint}>Loading…</p> : null}
      </div>
    </AdaptiveDialog>
  );
}
