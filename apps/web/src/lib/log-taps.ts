// The coach logger's add buttons as edits that are safe to apply again. A save whose reply is lost is retried by re-applying the
// page's unsaved edits on the server's copy, so each tap makes its ids ONCE (here, when tapped) and a repeat adds nothing.
import {
  addLogExercise,
  addLogRound,
  addLogSet,
  chooseSubstitute,
  replayIds,
  type ExercisePick,
  type LogBlockDoc,
  type LogExerciseDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';

type Edit = (l: WorkoutLogDoc) => WorkoutLogDoc;

/** "+ Add set": one id per tap; skipped if the exercise was switched since the tap. */
export function addSetTap(exercise: LogExerciseDoc, makeUuid: () => string, nowIso: string): Edit {
  const id = makeUuid();
  const sub = exercise.substituteId;
  return (l) => addLogSet(l, exercise.id, () => id, nowIso, sub);
}

/** "+ Add round": one id per exercise and slot (so an uneven superset gets the same ids on every run). */
export function addRoundTap(block: LogBlockDoc, makeUuid: () => string, nowIso: string): Edit {
  const made = new Map<string, string>();
  const idFor = (exerciseId: string, k: number) => {
    const key = `${exerciseId}:${k}`;
    if (!made.has(key)) made.set(key, makeUuid());
    return made.get(key)!;
  };
  const substitutes = Object.fromEntries(block.exercises.map((e) => [e.id, e.substituteId]));
  return (l) => addLogRound(l, block.id, makeUuid, nowIso, { idFor, substitutes });
}

/** "+ Exercise": ids made once for the tap. */
export function addExerciseTap(pick: ExercisePick, after: string | null, makeUuid: () => string, nowIso: string): Edit {
  const ids = replayIds(makeUuid);
  return (l) => addLogExercise(l, pick, ids(), nowIso, after);
}

/** "Switch": ids made once for the tap. */
export function switchTap(exerciseId: string, substituteId: string | null, makeUuid: () => string, nowIso: string): Edit {
  const ids = replayIds(makeUuid);
  return (l) => chooseSubstitute(l, exerciseId, substituteId, ids(), nowIso);
}
