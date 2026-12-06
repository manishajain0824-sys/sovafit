'use client';

import { useMemo, useRef } from 'react';
import {
  isSubstituteLocked,
  otherSubstituteOptions,
  substituteOptionLine,
  type ExercisePick,
  type LogExerciseDoc,
  type UnitsLike,
} from '@caltracker/shared';
import { AdaptiveDialog, type AdaptiveDialogHandle } from '@/components/ui';
import { ExerciseQuickPick, type QuickPickExtra } from '@/components/exercise-search/quick-pick';
import styles from './session.module.css';

/**
 * Swap (approved mockups C, C2, I3): any library exercise, for this session only, through the shared exercise search.
 * While no set of the exercise is ticked, the coach's substitutes come first; picking one is the same as Switch
 * (chooseSubstitute). Any other pick is a free swap (swapLogExercise), which Undo can take back.
 */
export function SwapPicker({
  exercise,
  workspaceId,
  units,
  onSubstitute,
  onSwap,
  onClose,
}: {
  exercise: LogExerciseDoc;
  workspaceId: string;
  units: UnitsLike;
  onSubstitute: (substituteId: string | null) => void;
  onSwap: (pick: ExercisePick) => void;
  onClose: () => void;
}) {
  const dialog = useRef<AdaptiveDialogHandle>(null);
  const done = (fn: () => void) => {
    fn();
    void dialog.current?.close();
  };
  // Memoised: the picker filters these exercises out of its library list (they show once, as substitutes).
  const extras: QuickPickExtra[] = useMemo(() => isSubstituteLocked(exercise)
    ? []
    : otherSubstituteOptions(exercise).map((o) => ({
        key: o.substituteId ?? 'planned',
        exerciseId: o.exerciseId,
        name: o.substituteId === null ? `${o.exerciseName} (planned)` : o.exerciseName,
        line: substituteOptionLine(o, units),
        onPick: () => done(() => onSubstitute(o.substituteId)),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `done` and `onSubstitute` only close the dialog and edit the log.
    [exercise, units]);
  return (
    <AdaptiveDialog
      ref={dialog}
      historyId={`swap-${exercise.id}`}
      title={`Swap ${exercise.exerciseName}`}
      subtitle="For this session only. The plan doesn't change."
      noKeyboardOnTouch
      className={styles.swapDialog ?? ''}
      onClose={onClose}
    >
      <ExerciseQuickPick
        workspaceId={workspaceId}
        excludeId={exercise.exerciseId}
        extraTitle="Coach's substitutes"
        extras={extras}
        onPick={(pick) => done(() => onSwap(pick))}
      />
    </AdaptiveDialog>
  );
}

/**
 * + Exercise: any library exercise, for this session only, right after the current page (after the whole superset).
 * The line under the title says where, in the same words as the client's phone (shared addExerciseLine).
 */
export function AddExercisePicker({
  subtitle,
  historyId,
  workspaceId,
  onPick,
  onClose,
}: {
  /** Where it goes (shared addExerciseLine); null for none. */
  subtitle: string | null;
  historyId: string;
  workspaceId: string;
  onPick: (pick: ExercisePick) => void;
  onClose: () => void;
}) {
  const dialog = useRef<AdaptiveDialogHandle>(null);
  return (
    <AdaptiveDialog
      ref={dialog}
      historyId={historyId}
      title="Add an exercise"
      {...(subtitle ? { subtitle } : {})}
      noKeyboardOnTouch
      className={styles.swapDialog ?? ''}
      onClose={onClose}
    >
      <ExerciseQuickPick
        workspaceId={workspaceId}
        onPick={(pick) => {
          // Closed first (its Back step taken back), then added: the add moves to a new page, which unmounts this
          // picker, and an unmount mid-close could step Back twice and leave the logger.
          void (async () => {
            await dialog.current?.close();
            onPick(pick);
          })();
        }}
      />
    </AdaptiveDialog>
  );
}
