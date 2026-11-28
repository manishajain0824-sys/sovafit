'use client';

import { useRef, useState, type ReactNode } from 'react';
import {
  activeSwap,
  chooseSubstitute,
  distanceUnitFor,
  formatClock,
  fromMeters,
  isSubstituteLocked,
  kgToInput,
  otherSubstituteOptions,
  parseClock,
  resolveSetValues,
  substituteOptionLine,
  substitutedFrom,
  toKg,
  toMeters,
  undoSwapLogExercise,
  type ActualPatch,
  type LogExerciseDoc,
  type LogSetDoc,
  type TrackingType,
  type Units,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { Button } from '@/components/ui';
import styles from './session.module.css';

/** The session logger's building blocks, used by the single-exercise table and the superset grid alike. */

export type Field = 'weight' | 'reps' | 'time' | 'distance';
export type Edit = (fn: (l: WorkoutLogDoc) => WorkoutLogDoc) => void;
const nowIso = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();

export const FIELDS: Record<TrackingType, Field[]> = {
  weight_reps: ['weight', 'reps'],
  reps: ['reps'],
  time: ['time'],
  distance: ['distance'],
  weight_time: ['weight', 'time'],
  weight: ['weight'],
  reps_time: ['reps', 'time'],
  weight_reps_time: ['weight', 'reps', 'time'],
};

/** A set's short label in the SET column: W for a warm-up, D for a drop, else the working set's number. */
export function setLabel(sets: readonly LogSetDoc[], index: number): string {
  const s = sets[index]!;
  if (s.setType === 'warmup') return 'W';
  if (s.setType === 'drop') return 'D';
  return String(sets.slice(0, index + 1).filter((x) => x.setType === 'normal').length);
}

/** A value in the coach's units, as the box shows it. */
export function toText(field: Field, value: number | null, units: Units): string {
  if (value === null) return '';
  switch (field) {
    case 'weight':
      return String(kgToInput(value, units));
    case 'reps':
      return String(value);
    case 'time':
      return formatClock(value);
    case 'distance':
      return String(fromMeters(value, distanceUnitFor(units)));
  }
}

/** What was typed, in stored units (kg, metres, seconds); null for blank; undefined when it is not allowed. */
export function fromText(field: Field, text: string, units: Units): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  if (field === 'time') {
    const s = parseClock(t);
    return s !== null && s <= 86400 ? s : undefined;
  }
  if (!/^\d*\.?\d+$/.test(t)) return undefined;
  const n = Number(t);
  if (field === 'reps') return Number.isInteger(n) && n <= 1000 ? n : undefined;
  if (field === 'weight') {
    const kg = toKg(n, units);
    return kg <= 1000 ? kg : undefined;
  }
  const m = toMeters(n, distanceUnitFor(units));
  return m <= 1_000_000 ? m : undefined;
}

export const actualOf = (s: LogSetDoc, f: Field) =>
  f === 'weight' ? s.actualWeightKg : f === 'reps' ? s.actualReps : f === 'time' ? s.actualDurationS : s.actualDistanceM;
export const patchOf = (f: Field, v: number | null): ActualPatch =>
  f === 'weight' ? { actualWeightKg: v } : f === 'reps' ? { actualReps: v } : f === 'time' ? { actualDurationS: v } : { actualDistanceM: v };
export const prefillOf = (v: ReturnType<typeof resolveSetValues>, f: Field) =>
  f === 'weight' ? v.weightKg : f === 'reps' ? v.reps : f === 'time' ? v.durationS : v.distanceM;

/**
 * One number box. Shows the stored number, or the pre-filled one greyed (that is what a tick saves). While the text
 * can't be saved (say "190" for a time), the log goes back to the value at focus, so a half-typed "19" is not left
 * saved; on blur unreadable text stays on screen, marked invalid.
 */
export function NumberCell({
  label,
  field,
  value,
  prefill,
  units,
  onCommit,
  focusKey,
}: {
  /** Marks the box so a new drop set's reps box can be focused ("<setId>:reps"). */
  focusKey?: string;
  label: string;
  field: Field;
  value: number | null;
  prefill: number | null;
  units: Units;
  onCommit: (v: number | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // The stored value when the box got focus: what an unreadable draft falls back to.
  const atFocus = useRef<number | null>(value);
  const text = draft ?? toText(field, value, units);
  const invalid = draft !== null && fromText(field, draft, units) === undefined;
  return (
    <input
      className={styles.cell}
      aria-label={label}
      data-focus-key={focusKey}
      aria-invalid={invalid || undefined}
      inputMode={field === 'reps' ? 'numeric' : field === 'time' ? 'text' : 'decimal'}
      value={text}
      placeholder={toText(field, prefill, units)}
      onFocus={() => {
        atFocus.current = value;
        // Keep an invalid draft from the last blur on screen; otherwise start from the stored value.
        if (!invalid) setDraft(toText(field, value, units));
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = fromText(field, e.target.value, units);
        if (v !== undefined) onCommit(v);
        else if (value !== atFocus.current) onCommit(atFocus.current);
      }}
      onBlur={() => {
        if (!invalid) setDraft(null);
      }}
    />
  );
}

/**
 * The coach's substitutes for this exercise (approved mockup LG4): a plain card under the exercise with each other
 * way to do it, its note and plan, and Switch, which does what the client's Swap does (chooseSubstitute): allowed
 * until a set is ticked. Nothing when the exercise has no substitutes.
 */
export function SubstituteCard({
  exercise,
  units,
  edit,
}: {
  exercise: LogExerciseDoc;
  units: Units;
  edit: (fn: (l: WorkoutLogDoc) => WorkoutLogDoc) => void;
}) {
  const others = otherSubstituteOptions(exercise);
  if (others.length === 0) return null;
  const locked = isSubstituteLocked(exercise);
  const from = substitutedFrom(exercise);
  const titleId = `subs-${exercise.id}`;
  return (
    <section className={styles.subCard} aria-labelledby={titleId} data-testid="substitute-card">
      <h4 id={titleId} className={styles.subTitle}>
        {from ? `Doing the substitute (planned: ${from.exerciseName})` : 'Machine taken? Substitute'}
      </h4>
      <ul className={styles.subList}>
        {others.map((o) => {
          const line = substituteOptionLine(o, units);
          const planned = o.substituteId === null;
          return (
            <li key={o.substituteId ?? 'planned'} className={styles.subRow}>
              <div className={styles.subText}>
                <span className={styles.subName}>{planned ? `${o.exerciseName} (planned)` : o.exerciseName}</span>
                {line ? <span className={styles.caption}>{line}</span> : null}
              </div>
              {locked ? null : (
                <Button
                  variant="secondary"
                  className={styles.subSwitch}
                  aria-label={`Switch to ${o.exerciseName}`}
                  onClick={() => edit((l) => chooseSubstitute(l, exercise.id, o.substituteId, uuid, nowIso()))}
                >
                  Switch
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {locked ? <p className={styles.caption}>A set is done, so this exercise can no longer be switched.</p> : null}
    </section>
  );
}

/**
 * The exercise's name with ⇄ Swap beside it (approved mockup A), and after a free swap "Swapped from <original> ·
 * Undo" under it (mockup D). Undo goes back to the original exactly (undoSwapLogExercise), ticks kept.
 */
export function ExerciseName({
  exercise,
  edit,
  onSwap,
  children,
}: {
  exercise: LogExerciseDoc;
  edit: (fn: (l: WorkoutLogDoc) => WorkoutLogDoc) => void;
  onSwap: () => void;
  children: ReactNode;
}) {
  // A stale snapshot (an older phone swapped back to the original) is no swap: no "Swapped from" line.
  const from = activeSwap(exercise);
  return (
    <div className={styles.nameBlock}>
      <div className={styles.nameRow}>
        {children}
        <Button variant="secondary" size="compact" className={styles.swapButton} aria-label={`Swap ${exercise.exerciseName}`} onClick={onSwap}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 8h15l-4-4M20 16H5l4 4" />
          </svg>
          Swap
        </Button>
      </div>
      {from ? (
        <p className={styles.swappedLine} data-testid="swapped-from">
          <span>Swapped from {from.exerciseName}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            className={styles.undoButton}
            aria-label={`Undo swap: back to ${from.exerciseName}`}
            onClick={() => edit((l) => undoSwapLogExercise(l, exercise.id, nowIso()))}
          >
            Undo
          </button>
        </p>
      ) : null}
    </div>
  );
}

