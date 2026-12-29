'use client';

import { useId, useState } from 'react';
import { substituteSetsLine, substituteSetShowsRest, weightIsEach, type UnitsLike } from '@caltracker/shared';
import type { WorkoutBlockDoc, WorkoutSubstituteDoc } from '@caltracker/shared';
import { ErrorText } from '@/components/ui';
import { AddSetButton, rowNames } from './block-editor';
import { Icon } from './icons';
import { type SetPatch } from './set-row';
import { SetTable } from './set-table';
import styles from './builder.module.css';

export type SubstituteActions = {
  onRemove: () => void;
  onNote: (note: string | null) => void;
  onAddSet: () => void;
  onRemoveSet: (setId: string) => void;
  onUpdateSet: (setId: string, patch: SetPatch) => void;
  onAddDrop: (setId: string) => void;
};

type Props = {
  block: WorkoutBlockDoc;
  exerciseIndex: number;
  substitute: WorkoutSubstituteDoc;
  units: UnitsLike;
  errors: ReadonlyMap<string, string[]>;
  actions: SubstituteActions;
  /** The exercise's Rest checkbox is off: no rest boxes. */
  restOff?: boolean;
  stacked?: boolean;
};

/**
 * One coach-added substitute under its exercise: its own card, "Or do this instead", with its own sets. The sets start
 * collapsed (a copy of the exercise's sets is usually right) and open by themselves when one has an error.
 */
export function SubstituteEditor({ block, exerciseIndex, substitute: sub, units, errors, actions, restOff = false, stacked = false }: Props) {
  const setsId = useId();
  // Dumbbells and kettlebells read "each", as on the exercise itself.
  const weightEach = weightIsEach(sub.equipment, sub.exerciseName);
  const [open, setOpen] = useState(false);
  const hasErrors =
    errors.has(`substitute:${sub.id}`) || sub.sets.some((s) => errors.has(`set:${s.id}`));
  const expanded = open || hasErrors;
  const names = rowNames(sub.sets);
  const restShown = sub.sets.map((_, si) => !restOff && substituteSetShowsRest(block, exerciseIndex, sub, si));

  return (
    <div className={`card-accent ${styles.substitute}`} aria-label={`Substitute: ${sub.exerciseName}`} role="group">
      <div className={styles.substituteHead}>
        <div className={styles.substituteAbout}>
          <span className={styles.substituteTile} aria-hidden="true">
            <Icon name="swap" size={24} />
          </span>
          <div className={styles.substituteText}>
            <span className={styles.substituteKicker}>Or do this instead</span>
            <span className={styles.substituteName}>{sub.exerciseName}</span>
            <span className={styles.substituteSets}>{substituteSetsLine(sub, units)}</span>
          </div>
        </div>
        <div className={styles.substituteTools}>
          <button
            type="button"
            className={`${styles.substituteButton} ${styles.substituteButtonFilled}`}
            aria-expanded={expanded}
            aria-controls={setsId}
            disabled={hasErrors}
            onClick={() => setOpen((o) => !o)}
          >
            {expanded ? 'Hide sets' : 'Edit sets'}
          </button>
          <button
            type="button"
            className={styles.substituteButton}
            aria-label={`Remove substitute ${sub.exerciseName}`}
            onClick={actions.onRemove}
          >
            Remove
          </button>
        </div>
      </div>
      {(errors.get(`substitute:${sub.id}`) ?? []).map((m) => (
        <ErrorText key={m} code="workout_fields_invalid" safe={false}>
          {m}
        </ErrorText>
      ))}
      <div id={setsId} hidden={!expanded} className={styles.substituteBody}>
        <SetTable
          sets={sub.sets}
          names={names.map((n) => `${sub.exerciseName} (substitute) ${n}`)}
          trackingType={sub.trackingType}
          units={units}
          restShown={restShown}
          errors={errors}
          onUpdate={actions.onUpdateSet}
          onRemove={actions.onRemoveSet}
          onAddDrop={actions.onAddDrop}
          compact={stacked}
          weightEach={weightEach}
          perSide={sub.perSide}
        />
        <div className={styles.exerciseFooter}>
          <AddSetButton label={`Add a set to substitute ${sub.exerciseName}`} trackingType={sub.trackingType} onClick={actions.onAddSet} />
          <label className={styles.exerciseNote}>
            <span className={styles.visuallyHidden}>Note for substitute {sub.exerciseName}</span>
            <input
              type="text"
              placeholder="Substitute note (optional)"
              maxLength={500}
              className={styles.input}
              value={sub.note ?? ''}
              onChange={(e) => actions.onNote(e.target.value === '' ? null : e.target.value)}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
