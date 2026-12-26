'use client';

import { useRef, useState, type ReactNode } from 'react';
import {
  activeSwap,
  distanceUnitFor,
  formatClock,
  fromMeters,
  inclineInput,
  isSubstituteLocked,
  levelInput,
  parseIncline,
  parseLevel,
  kgToInput,
  otherSubstituteOptions,
  parseClock,
  parseDecimalText,
  resolveSetValues,
  substituteOptionLine,
  substitutedFrom,
  toKg,
  toMeters,
  undoSwapLogExercise,
  isCardio,
  toTrackingType,
  type ActualPatch,
  type LogExerciseDoc,
  type LogSetDoc,
  type PerSide,
  type TrackingType,
  type WorkoutLogDoc,
  type UnitsLike,
  weightUnitOf,
} from '@caltracker/shared';
import { switchTap } from '@/lib/log-taps';
import { Button, Chip } from '@/components/ui';
import { useSelectOnFocus } from '@/components/workout-builder/select-on-focus';
import { MoreMenu } from '@/components/more-menu';
import styles from './session.module.css';

/** The session logger's building blocks, used by the single-exercise table and the superset grid alike. */

export type Field = 'weight' | 'reps' | 'time' | 'distance' | 'incline' | 'level';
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
  // Cardio: one session (or intervals) of time and distance, plus incline % or the machine's level.
  cardio: ['time', 'distance'],
  cardio_incline: ['time', 'distance', 'incline'],
  cardio_level: ['time', 'distance', 'level'],
  // Sleds and carries: "60 lb × 40 m".
  weight_distance: ['weight', 'distance'],
};

/** A set's short label in the SET column: W for a warm-up, D for a drop, else the working set's number. */
export function setLabel(sets: readonly LogSetDoc[], index: number): string {
  const s = sets[index]!;
  if (s.setType === 'warmup') return 'W';
  if (s.setType === 'drop') return 'D';
  return String(sets.slice(0, index + 1).filter((x) => x.setType === 'normal').length);
}

/** A value in the coach's units, as the box shows it. */
export function toText(field: Field, value: number | null, units: UnitsLike): string {
  if (value === null) return '';
  switch (field) {
    case 'weight':
      return String(kgToInput(value, weightUnitOf(units)));
    case 'reps':
      return String(value);
    case 'time':
      return formatClock(value);
    case 'distance':
      return String(fromMeters(value, distanceUnitFor(units)));
    case 'incline':
      return inclineInput(value);
    case 'level':
      return levelInput(value);
  }
}

/** What was typed, in stored units (kg, metres, seconds); null for blank; undefined when it is not allowed. */
export function fromText(field: Field, text: string, units: UnitsLike): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  if (field === 'time') {
    const s = parseClock(t);
    return s !== null && s <= 86400 ? s : undefined;
  }
  if (field === 'incline' || field === 'level') {
    const n = field === 'incline' ? parseIncline(t) : parseLevel(t);
    return n === null || Number.isNaN(n) ? undefined : n;
  }
  const n = parseDecimalText(t);
  if (n === null || n === undefined) return undefined;
  if (field === 'reps') return Number.isInteger(n) && n <= 1000 ? n : undefined;
  if (field === 'weight') {
    const kg = toKg(n, weightUnitOf(units));
    return kg <= 1000 ? kg : undefined;
  }
  const m = toMeters(n, distanceUnitFor(units));
  return m <= 1_000_000 ? m : undefined;
}

export function actualOf(s: LogSetDoc, f: Field): number | null {
  switch (f) {
    case 'weight':
      return s.actualWeightKg;
    case 'reps':
      return s.actualReps;
    case 'time':
      return s.actualDurationS;
    case 'distance':
      return s.actualDistanceM;
    case 'incline':
      return s.actualInclinePct ?? null;
    case 'level':
      return s.actualLevel ?? null;
  }
}
export function patchOf(f: Field, v: number | null): ActualPatch {
  switch (f) {
    case 'weight':
      return { actualWeightKg: v };
    case 'reps':
      return { actualReps: v };
    case 'time':
      return { actualDurationS: v };
    case 'distance':
      return { actualDistanceM: v };
    case 'incline':
      return { actualInclinePct: v };
    case 'level':
      return { actualLevel: v };
  }
}
export function prefillOf(v: ReturnType<typeof resolveSetValues>, f: Field): number | null {
  switch (f) {
    case 'weight':
      return v.weightKg;
    case 'reps':
      return v.reps;
    case 'time':
      return v.durationS;
    case 'distance':
      return v.distanceM;
    case 'incline':
      return v.inclinePct ?? null;
    case 'level':
      return v.level ?? null;
  }
}

/**
 * A table's column names: "LB" / "REPS / LEG" / "TIME" / "DIST (KM)" / "INCLINE %" / "LEVEL". Cardio's distance says
 * what it is ("DIST (KM)"), and the library's per-side wording reads on reps (and on time without reps).
 */
export function fieldHeaders(trackingType: TrackingType, units: UnitsLike, weight: string, perSide: PerSide | null | undefined): Record<Field, string> {
  const dist = distanceUnitFor(units).toUpperCase();
  const side = perSide ? ` / ${perSide.toUpperCase()}` : '';
  const hasReps = FIELDS[toTrackingType(trackingType)].includes('reps');
  return {
    weight,
    reps: `REPS${side}`,
    time: `TIME${hasReps ? '' : side}`,
    distance: isCardio(trackingType) ? `DIST (${dist})` : dist,
    incline: 'INCLINE %',
    level: 'LEVEL',
  };
}

/**
 * One number box. Shows the stored number, or the pre-filled one greyed (that is what a tick saves). While the text
 * can't be saved (say "190" for a time), the log goes back to the value before the typing, so a half-typed "19" is not left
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
  units: UnitsLike;
  onCommit: (v: number | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // The stored value when typing in the box began: what an unreadable draft falls back to.
  const atFocus = useRef<number | null>(value);
  // Tapping a filled box selects its number, so typing replaces it (the workout builder's own behaviour).
  const selecting = useSelectOnFocus();
  const text = draft ?? toText(field, value, units);
  const invalid = draft !== null && fromText(field, draft, units) === undefined;
  return (
    <input
      className={styles.cell}
      aria-label={label}
      data-focus-key={focusKey}
      aria-invalid={invalid || undefined}
      inputMode={field === 'reps' || field === 'level' ? 'numeric' : field === 'time' ? 'text' : 'decimal'}
      value={text}
      placeholder={toText(field, prefill, units)}
      {...selecting}
      onFocus={(e) => {
        atFocus.current = value;
        // An invalid draft from the last blur stays on screen; otherwise the stored value shows until a key is typed (so a
        // newer value from another tab shows in a box that is only focused).
        selecting.onFocus(e);
      }}
      onChange={(e) => {
        if (draft === null) atFocus.current = value;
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
  units: UnitsLike;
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
                  onClick={() => edit(switchTap(exercise.id, o.substituteId, uuid, nowIso()))}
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
 * "+ Exercise": one more exercise for this session only, right after this page (a 44 px pill, like Swap). With
 * `unavailable` (the session is full) it stays focusable at half strength and says why (UI rules §4.2).
 */
export function AddExerciseButton({ after, unavailable = null, onClick }: { after: string; unavailable?: string | null; onClick: () => void }) {
  return (
    <Button
      variant="secondary"
      size="compact"
      className={styles.swapButton}
      aria-label={`Add an exercise after ${after}`}
      disabled={unavailable !== null}
      disabledReason={unavailable ?? undefined}
      title={unavailable ?? undefined}
      onClick={onClick}
    >
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M12 5v14M5 12h14" />
      </svg>
      Exercise
    </Button>
  );
}

/**
 * The exercise's name with ⇄ Swap beside it (approved mockup A), then + Exercise and, on an exercise added for this
 * session, "Added today" and a ··· with Remove exercise. After a free swap "Swapped from <original> · Undo" goes under
 * it (mockup D). Undo goes back to the original exactly (undoSwapLogExercise), ticks kept.
 */
export function ExerciseName({
  exercise,
  edit,
  onSwap,
  added = null,
  onAddExercise,
  addExerciseReason = null,
  onRemove,
  children,
}: {
  exercise: LogExerciseDoc;
  edit: (fn: (l: WorkoutLogDoc) => WorkoutLogDoc) => void;
  onSwap: () => void;
  /** "Added today" on an exercise added for this session only (shared addedLabel). */
  added?: string | null;
  /** + Exercise after Swap: only where this name is the page's title. */
  onAddExercise?: (() => void) | undefined;
  /** The session is full: + Exercise is unavailable, with this reason. */
  addExerciseReason?: string | null;
  /** ··· → Remove exercise (an added exercise). */
  onRemove?: (() => void) | undefined;
  children: ReactNode;
}) {
  // A stale snapshot (an older phone swapped back to the original) is no swap: no "Swapped from" line.
  const from = activeSwap(exercise);
  return (
    <div className={styles.nameBlock}>
      <div className={styles.nameRow}>
        {children}
        {added ? <Chip tone="info">{added}</Chip> : null}
        <Button variant="secondary" size="compact" className={styles.swapButton} aria-label={`Swap ${exercise.exerciseName}`} onClick={onSwap}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 8h15l-4-4M20 16H5l4 4" />
          </svg>
          Swap
        </Button>
        {onAddExercise ? <AddExerciseButton after={exercise.exerciseName} unavailable={addExerciseReason} onClick={onAddExercise} /> : null}
        {onRemove ? (
          <MoreMenu label={`More for ${exercise.exerciseName}`} sheetOnPhone items={[{ label: 'Remove exercise', danger: true, onSelect: onRemove }]} />
        ) : null}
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

