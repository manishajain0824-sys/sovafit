import { workingGroups } from './drops';
import { isAmrap } from './amrap';
import { liveExercises } from './flow';
import { addLogSet, MAX_LOG_SETS, removeLogSet } from './ops';
import type { LogBlockDoc, LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from './schema';

/**
 * Deleting sets in the logger without "Are you sure?" (approved logger board, 2026-11-28): the sets go at once and an
 * Undo puts them back in their place with their numbers and ticks. A set's drops go with it. An exercise keeps at
 * least one working set, so its last one can't be deleted.
 */

/** Sets taken out of one exercise: where they were and what they were, for Undo. */
export type RemovedSets = {
  logExerciseId: string;
  /** Their place when taken out: where Undo puts them back when the set before them (afterId) is gone. */
  index: number;
  sets: LogSetDoc[];
  /**
   * The set just before them when taken out (null when they were first). Undo puts them back after it (and, for a
   * working set, after that set's drops as they are by then), so a drop added meanwhile keeps its own set. Optional:
   * a removal made without it falls back to `index`.
   */
  afterId?: string | null;
};

/**
 * Whether a set may be deleted: a drop always; a working set unless it is the exercise's last working set; a warm-up
 * unless it is the exercise's last set. (Stricter than removeLogSet, which also counts warm-ups.)
 */
export function canRemoveLogSet(ex: Pick<LogExerciseDoc, 'sets'>, setId: string): boolean {
  const target = ex.sets.find((s) => s.id === setId);
  if (!target) return false;
  if (target.setType === 'drop') return true;
  if (target.setType === 'normal') return ex.sets.filter((s) => s.setType === 'normal').length > 1;
  return ex.sets.filter((s) => s.setType !== 'drop').length > 1;
}

/** What removeLogSet takes out for this set (the set and, for a working set, its drops), or null when it can't. */
export function setRemoval(ex: LogExerciseDoc, setId: string): RemovedSets | null {
  if (!canRemoveLogSet(ex, setId)) return null;
  const index = ex.sets.findIndex((s) => s.id === setId);
  let end = index + 1;
  if (ex.sets[index]!.setType !== 'drop') while (ex.sets[end]?.setType === 'drop') end += 1;
  return { logExerciseId: ex.id, index, sets: ex.sets.slice(index, end), afterId: index > 0 ? ex.sets[index - 1]!.id : null };
}

/** Takes out what the removals name (each as setRemoval described it), in one go. Same doc when nothing changed. */
export function removeLogSets(log: WorkoutLogDoc, removed: readonly RemovedSets[], nowIso: string): WorkoutLogDoc {
  return removed.reduce((l, r) => (r.sets[0] ? removeLogSet(l, r.logExerciseId, r.sets[0].id, nowIso) : l), log);
}

/**
 * Where a removal goes back in `sets`: after the set it followed, else at its old index; a working set (or warm-up)
 * never lands inside another set's drops, so it goes past them.
 */
function restoreAt(sets: readonly LogSetDoc[], r: RemovedSets): number | null {
  if (r.afterId === null) return r.sets[0]?.setType === 'drop' ? null : 0;
  const anchor = r.afterId === undefined ? -1 : sets.findIndex((s) => s.id === r.afterId);
  // A lone drop whose set (its anchor) is gone has nowhere right to go: it would land under another set.
  if (anchor < 0 && r.sets[0]?.setType === 'drop') return null;
  let at = anchor < 0 ? Math.min(r.index, sets.length) : anchor + 1;
  if (r.sets[0]?.setType !== 'drop') while (sets[at]?.setType === 'drop') at += 1;
  return at;
}

/**
 * Whether Undo can put the removals back: false (with the exercise) when one would take an exercise past
 * MAX_LOG_SETS, which the server refuses. Removals already back are not counted.
 */
export function restoreFits(log: WorkoutLogDoc, removed: readonly RemovedSets[]): { ok: true } | { ok: false; logExerciseId: string } {
  for (const e of log.blocks.flatMap((b) => b.exercises)) {
    const adding = removed
      .filter((r) => r.logExerciseId === e.id && !r.sets.some((s) => e.sets.some((x) => x.id === s.id)))
      .reduce((n, r) => n + r.sets.length, 0);
    if (adding > 0 && e.sets.length + adding > MAX_LOG_SETS) return { ok: false, logExerciseId: e.id };
  }
  return { ok: true };
}

/**
 * Undo: puts removed sets back where they were (see restoreAt), with their numbers and ticks. A removal whose sets are
 * already back (or whose exercise is gone) is skipped. All or nothing: when it would take an exercise past
 * MAX_LOG_SETS (restoreFits) nothing changes. Same doc when nothing changed.
 */
export function restoreLogSets(log: WorkoutLogDoc, removed: readonly RemovedSets[], nowIso: string): WorkoutLogDoc {
  if (!restoreFits(log, removed).ok) return log;
  // Sets never come back into an AMRAP (none can be taken out of one: ops.ts refuses).
  if (log.blocks.some((b) => isAmrap(b) && b.exercises.some((e) => removed.some((r) => r.logExerciseId === e.id)))) return log;
  let changed = false;
  const blocks = log.blocks.map((b) => ({
    ...b,
    exercises: b.exercises.map((e) => {
      let sets = e.sets;
      for (const r of removed) {
        if (r.logExerciseId !== e.id || r.sets.length === 0) continue;
        if (r.sets.some((s) => sets.some((x) => x.id === s.id))) continue;
        const at = restoreAt(sets, r);
        if (at === null) continue;
        sets = [...sets.slice(0, at), ...r.sets, ...sets.slice(at)];
      }
      if (sets === e.sets) return e;
      changed = true;
      return { ...e, sets };
    }),
  }));
  return changed ? { ...log, blocks, lastActivityAt: nowIso, revision: log.revision + 1 } : log;
}

/**
 * A superset round to delete: each exercise's working set in that round (1-based working round, warm-ups not counted;
 * see workingGroups) with its drops. Null when it can't go: it would take an exercise's last working set.
 */
export function roundRemoval(block: LogBlockDoc, round: number): RemovedSets[] | null {
  if (isAmrap(block)) return null;
  const out: RemovedSets[] = [];
  for (const { exercise } of liveExercises(block)) {
    const g = workingGroups(exercise.sets)[round - 1];
    if (!g) continue;
    const r = setRemoval(exercise, g.set.id);
    if (!r) return null;
    out.push(r);
  }
  return out.length > 0 ? out : null;
}

/** Whether any set of the removal is ticked (deleting a superset round with ticked sets still asks first). */
export const removalHasTicks = (removed: readonly RemovedSets[]): boolean => removed.some((r) => r.sets.some((s) => s.completedAt !== null));

/**
 * "+ Add round" in a superset: every exercise gets working sets up to one round more than the longest, so uneven
 * exercises line up again (same rule as the client app; warm-ups don't count as rounds).
 */
export function addLogRound(
  log: WorkoutLogDoc,
  blockId: string,
  makeId: () => string,
  nowIso: string,
  /**
   * For a tap that may be applied again (a save retried after a lost reply): `idFor(exerciseId, k)` gives the id of the
   * k-th new set of that exercise, the same on every run; `substitutes` is each exercise's `substituteId` at the tap.
   * The whole round is skipped when any of those ids is already in the log; an exercise switched since the tap is skipped alone.
   */
  retry?: { idFor: (exerciseId: string, k: number) => string; substitutes: Readonly<Record<string, string | null>> },
): WorkoutLogDoc {
  const block = log.blocks.find((b) => b.id === blockId);
  if (!block || isAmrap(block)) return log;
  const live = liveExercises(block);
  const counts = live.map(({ exercise }) => workingGroups(exercise.sets).length);
  const longest = Math.max(0, ...counts);
  // An exercise switched since the tap sits this round out (its sets were replaced); the others still get theirs.
  const switched = (id: string, substituteId: string | null) => retry !== undefined && id in retry.substitutes && retry.substitutes[id] !== substituteId;
  if (retry) {
    const have = new Set(log.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets.map((s) => s.id))));
    const planned = live.flatMap(({ exercise }, i) =>
      switched(exercise.id, exercise.substituteId) ? [] : Array.from({ length: Math.max(0, longest + 1 - counts[i]!) }, (_, k) => retry.idFor(exercise.id, k)),
    );
    if (planned.some((id) => have.has(id))) return log;
  }
  let next = log;
  live.forEach(({ exercise }, i) => {
    if (switched(exercise.id, exercise.substituteId)) return;
    for (let k = counts[i]!; k < longest + 1; k += 1) {
      const id = retry ? retry.idFor(exercise.id, k - counts[i]!) : undefined;
      next = addLogSet(next, exercise.id, id ? () => id : makeId, nowIso);
    }
  });
  return next;
}
