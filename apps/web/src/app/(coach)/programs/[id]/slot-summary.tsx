'use client';

import { useEffect, useId, useState } from 'react';
import { workoutSummaryRows, type UnitsLike } from '@caltracker/shared';
import { AdaptiveDialog, Button } from '@/components/ui';
import { loadSlotWorkout, type SlotWorkout } from '../actions';
import type { LibraryWorkout, Slot } from './program-grid';
import { ALTERNATES_MAX, type Alternate } from './alternates';
import styles from '../programs.module.css';

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Tap a workout on the plan: a card with its exercises (one line each), its notes and how many days of the program
 * use it, with Edit workout, Copy to…, Move to… and Remove from day, in the shared AdaptiveDialog (a bottom sheet
 * on a phone). ×, Escape and Back close it.
 * Workout swap (8 Dec 2026): under it, the day's alternates (workouts a client may do instead), with "+ Add alternate"
 * and "Same alternates on Day N of every week".
 */
export function SlotSummary({
  slot,
  units,
  alternates = [],
  everyWeek = false,
  weeks = 1,
  library = [],
  onAlternates,
  onEdit,
  onMove,
  onCopy,
  onRemove,
  onClose,
}: {
  slot: Slot;
  units: UnitsLike;
  /** The day's alternates, in order. */
  alternates?: Alternate[];
  /** Every week has the same alternates on this day (the box starts ticked). */
  everyWeek?: boolean;
  weeks?: number;
  library?: LibraryWorkout[];
  /** Saves the day's alternates (or that day's in every week). */
  onAlternates?: (workouts: LibraryWorkout[], everyWeek: boolean) => void;
  onEdit: (workout: SlotWorkout) => void;
  onMove: () => void;
  onCopy: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [workout, setWorkout] = useState<SlotWorkout | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    loadSlotWorkout(slot.id)
      .then((w) => {
        if (!live) return;
        if (w) setWorkout(w);
        else setFailed(true);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [slot.id]);

  const rows = workout ? workoutSummaryRows(workout.doc, units) : [];

  return (
    <AdaptiveDialog
      historyId={`slot-${slot.id}`}
      title={workout?.doc.name ?? slot.workoutName}
      subtitle={
        <>
          <span className={styles.eyebrow}>
            WEEK {slot.week} · DAY {slot.day}
          </span>
          {workout ? (
            <>
              <br />
              {count(rows.length, 'exercise')} · used on {count(workout.daysInProgram, 'day')} in this program
            </>
          ) : null}
        </>
      }
      onClose={onClose}
      noKeyboardOnTouch
      footer={
        <div className={styles.summaryActions}>
          <Button variant="secondary" onClick={onCopy} phSafe>
            Copy to…
          </Button>
          <Button variant="secondary" onClick={onMove} phSafe>
            Move to…
          </Button>
          <Button variant="secondary" className={styles.dangerText} onClick={onRemove} phSafe>
            Remove from day
          </Button>
          <Button disabled={!workout} onClick={() => workout && onEdit(workout)} phSafe>
            Edit workout
          </Button>
        </div>
      }
    >
      {failed ? <p className={styles.dialogBody}>Couldn’t load this workout. Close this and try again.</p> : null}
      {!workout && !failed ? <p className={styles.caption}>Loading…</p> : null}
      {workout?.doc.notes ? <p className={styles.notesBox}>{workout.doc.notes}</p> : null}
      {workout ? (
        <>
        <ol className={styles.summaryList} aria-label="Exercises">
          {rows.map((r, i) => (
            <li key={r.key} className={styles.summaryRow}>
              <span className={styles.summaryNumber} aria-hidden="true">
                {i + 1}
              </span>
              <span className={styles.summaryText}>
                <span className={styles.summaryName}>{r.name}</span>
                <span className={styles.caption}>{r.line}</span>
              </span>
            </li>
          ))}
        </ol>
        {onAlternates ? (
          <AlternatesPanel
            day={slot.day}
            plannedId={slot.workoutId}
            alternates={alternates}
            everyWeek={everyWeek}
            weeks={weeks}
            library={library}
            onChange={onAlternates}
          />
        ) : null}
        </>
      ) : null}
    </AdaptiveDialog>
  );
}

/**
 * "Alternates · client may do one instead": the day's alternate workouts (× removes one), "+ Add alternate" (pick from
 * the library) and "Same alternates on Day N of every week". Each change saves at once.
 */
function AlternatesPanel({
  day,
  plannedId,
  alternates,
  everyWeek,
  weeks,
  library,
  onChange,
}: {
  day: number;
  plannedId: string;
  alternates: Alternate[];
  everyWeek: boolean;
  weeks: number;
  library: LibraryWorkout[];
  onChange: (workouts: LibraryWorkout[], everyWeek: boolean) => void;
}) {
  const [all, setAll] = useState(everyWeek);
  const [adding, setAdding] = useState(false);
  const headingId = useId();
  const pickId = useId();
  const current = alternates.map((a) => ({ id: a.workoutId, name: a.workoutName }));
  const choices = library.filter((w) => w.id !== plannedId && !current.some((c) => c.id === w.id));
  const full = current.length >= ALTERNATES_MAX;

  return (
    <section className={styles.altPanel} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.eyebrow}>
        ALTERNATES · CLIENT MAY DO ONE INSTEAD
      </h3>
      {current.length === 0 ? <p className={styles.caption}>None yet. Clients with swapping off see Swap only on days with alternates.</p> : null}
      <ul className={styles.altList}>
        {current.map((w) => (
          <li key={w.id} className={styles.altRow} data-testid="alternate-row">
            <span className={styles.altName}>{w.name}</span>
            <button
              type="button"
              className={styles.altRemove}
              aria-label={`Remove ${w.name} as an alternate`}
              onClick={() => onChange(current.filter((c) => c.id !== w.id), all)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      {adding ? (
        <div className={styles.altPick}>
          <label htmlFor={pickId} className={styles.caption}>
            Pick a workout
          </label>
          <select
            id={pickId}
            className={styles.altSelect}
            defaultValue=""
            autoFocus
            data-testid="alternate-pick"
            onChange={(e) => {
              const w = choices.find((c) => c.id === e.target.value);
              if (w) onChange([...current, w], all);
              setAdding(false);
            }}
          >
            <option value="" disabled>
              Choose…
            </option>
            {choices.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <Button variant="quiet" size="compact" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        <button type="button" className={styles.altAdd} onClick={() => setAdding(true)} disabled={full || choices.length === 0} data-testid="alternate-add">
          + Add alternate
        </button>
      )}
      {weeks > 1 ? (
        <label className={styles.altEvery}>
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => {
              setAll(e.target.checked);
              // Ticking copies this day's alternates to every week; unticking leaves the weeks as they are.
              if (e.target.checked) onChange(current, true);
            }}
          />
          <span>Same alternates on Day {day} of every week</span>
        </label>
      ) : null}
      <p className={styles.caption}>Clients with swapping on can also swap to any workout in their program. Others only see these alternates.</p>
    </section>
  );
}
