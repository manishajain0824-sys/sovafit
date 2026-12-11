'use client';

import type { CSSProperties } from 'react';
import { distanceUnitFor, followerHint, isCardio, showsAutoFilled, targetFieldsFor, type UnitsLike, weightUnitOf } from '@caltracker/shared';
import type { PerSide, TrackingType, WorkoutSetDoc } from '@caltracker/shared';
import { MAX_SETS } from '@caltracker/shared';
import { SetRow, type SetPatch } from './set-row';
import styles from './builder.module.css';

type Props = {
  sets: readonly WorkoutSetDoc[];
  /** Accessible row names, e.g. "Barbell Squat set 2". */
  names: readonly string[];
  trackingType: TrackingType;
  units: UnitsLike;
  /** Per set: false when it has no rest box (Rest is off, or a superset exercise that runs straight into the next). */
  restShown: readonly boolean[];
  errors: ReadonlyMap<string, string[]>;
  onUpdate: (setId: string, patch: SetPatch) => void;
  onRemove: (setId: string) => void;
  /** "Add drop set after this" on a set's type menu: a drop under that set of this exercise only. */
  onAddDrop?: (setId: string) => void;
  /** The phone exercise editor: smaller boxes, "Wt" at three or more boxes. */
  compact?: boolean;
  /** A dumbbell or kettlebell exercise: the weight is per dumbbell, "Weight (lb each)" (board WB4). */
  weightEach?: boolean;
  /**
   * The planned exercise's sets (not a substitute's): later sets that still copy set 1 show dashed, with the hint
   * "Sets 2–3 copy set 1 until you change them" under the table (board WB1).
   */
  autoFill?: boolean;
  /** The library's per-side wording: "Reps / leg" (lunges), "Reps / side". */
  perSide?: PerSide | null | undefined;
};

/**
 * An exercise's sets as one slim table (approved mockups CW7), the same on every size: the column names once on top
 * (Set · Type · the boxes the exercise tracks · Rest), then one row per set on the same columns, ending in a fixed
 * slot for × (or, on touch screens, the focused box's − / +). `--set-cols` sizes the columns to this exercise's boxes.
 * `compact` (a phone): at three or more boxes the weight column is called "Wt". A dumbbell exercise's column says
 * "lb each" (may wrap in a narrow column).
 */
export function SetTable({ sets, names, trackingType, units, restShown, errors, onUpdate, onRemove, onAddDrop, compact = false, weightEach = false, autoFill = false, perSide = null }: Props) {
  const fields = targetFieldsFor(trackingType);
  const hasRest = sets.some((s, i) => restShown[i] && s.setType !== 'drop');
  const boxes = fields.length + (hasRest ? 1 : 0);
  // Non-breaking inside the brackets: a narrow phone column wraps it as "Wt" over "(lb each)".
  const unit = weightEach ? `${weightUnitOf(units)}\u00a0each` : weightUnitOf(units);
  const weightName = compact && boxes >= 3 ? `Wt (${unit})` : `Weight (${unit})`;
  const hint = autoFill ? followerHint(sets) : null;
  const side = perSide ? ` / ${perSide}` : '';
  const columns: string[] = [
    ...(fields.includes('reps') ? [`Reps${side}`] : []),
    ...(fields.includes('weight') ? [weightName] : []),
    ...(fields.includes('duration') ? [`Time${fields.includes('reps') ? '' : side}`] : []),
    ...(fields.includes('distance') ? [`Distance (${distanceUnitFor(units)})`] : []),
    ...(fields.includes('incline') ? ['Incline %'] : []),
    ...(fields.includes('level') ? ['Level'] : []),
    // Same rule as SetRow: a drop never has a rest box.
    ...(hasRest ? ['Rest'] : []),
  ];
  // Number, type letter, one share of the width per box (at most 8rem each, so short rows don't stretch), the tray.
  const style = { '--set-cols': `var(--set-num) var(--set-type) repeat(${columns.length}, minmax(0, 8rem)) 1fr var(--set-tray)` } as CSSProperties;
  return (
    <div
      className={styles.sets}
      style={style}
      data-compact={compact || undefined}
      data-many={boxes >= 3 || undefined}
      // Four boxes: the end slot stays × sized, so every box keeps room for "102.5" or "10:00" (no − / +; typing
      // and the ↑ / ↓ keys still step).
      data-crowded={boxes >= 4 || undefined}
    >
      <div className={styles.setColumns} aria-hidden="true">
        {/* A cardio exercise is a session of intervals, never "sets". */}
        <span>{isCardio(trackingType) ? '#' : 'Set'}</span>
        <span>Type</span>
        {columns.map((caption) => (
          <span key={caption} data-wrap={(weightEach && caption === weightName) || undefined}>
            {caption}
          </span>
        ))}
      </div>
      {sets.map((s, si) => (
        <SetRow
          key={s.id}
          set={s}
          number={si + 1}
          name={names[si]!}
          trackingType={trackingType}
          units={units}
          showRest={restShown[si]!}
          restColumn={hasRest}
          canRemove={sets.length > 1}
          canDrop={si > 0}
          errors={errors.get(`set:${s.id}`) ?? []}
          onChange={(patch) => onUpdate(s.id, patch)}
          onRemove={() => onRemove(s.id)}
          {...(onAddDrop ? { onAddDrop: () => onAddDrop(s.id) } : {})}
          roomForDrop={sets.length < MAX_SETS}
          compact={compact}
          weightEach={weightEach}
          autoFilled={autoFill && showsAutoFilled(sets, si, trackingType)}
        />
      ))}
      {hint ? (
        <p className={styles.autoFillHint} data-testid="autofill-hint">
          <span className={styles.autoFillSwatch} aria-hidden="true" />
          {hint}
        </p>
      ) : null}
    </div>
  );
}
