import type { LogSetDoc, WorkoutLogDoc } from './schema';

/** A set "Mark all" changed: what it was and what Mark all made it. */
export type MarkedSet = { before: LogSetDoc; after: LogSetDoc };

const same = (a: LogSetDoc, b: LogSetDoc) => JSON.stringify(a) === JSON.stringify(b);
const allSets = (log: WorkoutLogDoc) => log.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets));

/** The sets that differ between the log before an edit and after it (matched by id), for Undo. */
export function markedSets(before: WorkoutLogDoc, after: WorkoutLogDoc): MarkedSet[] {
  const was = new Map(allSets(before).map((s) => [s.id, s]));
  return allSets(after).flatMap((s) => {
    const b = was.get(s.id);
    return b && !same(b, s) ? [{ before: b, after: s }] : [];
  });
}

/**
 * Undo for "Mark all": each set it changed goes back to exactly what it was (ticks and typed values), but only while
 * it is still as Mark all left it; a set the coach has edited since, and every other set, stays as it is. The same log
 * back when there is nothing to put back (a second Undo); otherwise a new revision, so it saves like any edit.
 */
export function undoMarked(current: WorkoutLogDoc, marked: readonly MarkedSet[]): WorkoutLogDoc {
  const back = new Map<string, LogSetDoc>();
  for (const m of marked) back.set(m.after.id, m.before);
  let changed = false;
  const blocks = current.blocks.map((b) => ({
    ...b,
    exercises: b.exercises.map((e) => ({
      ...e,
      sets: e.sets.map((s) => {
        const m = marked.find((x) => x.after.id === s.id);
        if (!m || !same(s, m.after)) return s;
        changed = true;
        return back.get(s.id)!;
      }),
    })),
  }));
  return changed ? { ...current, blocks, revision: current.revision + 1 } : current;
}
