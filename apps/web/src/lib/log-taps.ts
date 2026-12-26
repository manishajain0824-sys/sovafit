// The coach logger's add buttons as edits that are safe to apply again. A save whose reply is lost is retried by re-applying the
// page's unsaved edits on the server's copy, so each tap makes its ids ONCE (here, when tapped) and a repeat adds nothing.
import {
  addLogExercise,
  addLogRound,
  addLogSet,
  chooseSubstitute,
  removeLogSets,
  replayIds,
  setRemoval,
  type ExercisePick,
  type LogBlockDoc,
  type LogExerciseDoc,
  type RemovedSets,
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

/**
 * Delete sets, with what its Undo puts back. When the delete runs again on a newer copy, `removed` becomes the sets as
 * they were there, so Undo never brings back numbers older than another tab's. A set already gone keeps what it was;
 * one that may no longer go (another tab made it the exercise's last working set) stays.
 */
export function deleteSetsTap(removals: readonly RemovedSets[], nowIso: string): { edit: Edit; removed: RemovedSets[] } {
  const removed = [...removals];
  const edit: Edit = (l) => {
    let out = l;
    removed.forEach((r, i) => {
      const ex = out.blocks.flatMap((b) => b.exercises).find((e) => e.id === r.logExerciseId);
      const now = ex && r.sets[0] ? setRemoval(ex, r.sets[0].id) : null;
      if (!now) return;
      removed[i] = now;
      out = removeLogSets(out, [now], nowIso);
    });
    return out;
  };
  return { edit, removed };
}
