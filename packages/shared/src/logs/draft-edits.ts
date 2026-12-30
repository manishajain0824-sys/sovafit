import { AMRAP_MAX_TOTAL, isAmrap } from './amrap';
import { activeSwap, completeSet, setExerciseNote, setLogNotes, uncompleteSet, updateActual } from './ops';
import type { LogEdit } from './rebase';
import type { LogBlockDoc, LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from './schema';
import { convertedWeightSetIds, swapMarks, swapSnapshot, swapUnmarked } from './swap-weight';

const ACTUALS = ['actualReps', 'actualWeightKg', 'actualDurationS', 'actualDistanceM', 'actualInclinePct', 'actualLevel'] as const;

type Found = { set: LogSetDoc; exercise: LogExerciseDoc };

function setsById(log: WorkoutLogDoc): Map<string, Found> {
  return new Map(log.blocks.flatMap((b) => b.exercises.flatMap((exercise) => exercise.sets.map((set) => [set.id, { set, exercise }] as const))));
}

function exercisesById(log: WorkoutLogDoc): Map<string, LogExerciseDoc> {
  return new Map(log.blocks.flatMap((b) => b.exercises.map((e) => [e.id, e] as const)));
}

/** The log's shape: blocks, picks, exercises (and what is done for each) and their sets, in order. */
function shape(log: WorkoutLogDoc): string {
  return JSON.stringify(
    log.blocks.map((b) => [b.id, b.pickedExerciseId, b.exercises.map((e) => [e.id, e.exerciseId, e.substituteId, e.sets.map((s) => [s.id, s.setType])])]),
  );
}

const sameExercise = (a: LogExerciseDoc, b: LogExerciseDoc) => a.exerciseId === b.exerciseId && a.substituteId === b.substituteId;

/**
 * Marks a set's weight as converted on another copy of the log, where the merge puts the number a swap or
 * Undo worked out on this device. Same object back when it can't be said: an unmarked swap (older build), whose other
 * sets would then read as settled.
 */
function markConvertedWeight(log: WorkoutLogDoc, setId: string): WorkoutLogDoc {
  const blocks = log.blocks.map((b) => ({
    ...b,
    exercises: b.exercises.map((e) => {
      if (!e.sets.some((s) => s.id === setId)) return e;
      const swap = activeSwap(e);
      if (swap && swapUnmarked(swap, e)) return e;
      const converted = convertedWeightSetIds(e);
      const done = swapMarks(e.sets, (s) => s.id === setId || converted.has(s.id), e.swappedFrom?.done);
      return { ...e, swappedFrom: { ...(swap ?? swapSnapshot(e)), done } };
    }),
  }));
  return { ...log, blocks };
}

/** JSON with sorted keys, so two copies of the same value compare equal whatever order their keys came in. */
function canon(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x !== null && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x,
  );
}

/** A tick time as an instant: the server writes "+00:00" where the phone writes "Z" (review 28 Dec, round 2). */
function instant(t: string | null): number | string | null {
  if (t === null) return null;
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? t : ms;
}

/**
 * What an AMRAP block holds as one value: its rounds and clock (missing = null; its times are already numbers), and
 * each set's total and tick (as an instant).
 */
function amrapValue(b: LogBlockDoc): string {
  return canon([b.amrap ?? null, b.exercises.map((e) => e.sets.map((s) => [s.id, s.actualReps, instant(s.completedAt)]))]);
}

/**
 * `l`'s clock is an UNFINISHED earlier save of the draft's own (review 28 Dec): the same start, its rounds the first of
 * the draft's, not ended or saved, and its rounds and totals still the ones the laps give. A copy ended or corrected
 * by hand elsewhere is never replaced whole: that is a conflict, and it stays.
 */
function earlierSaveOf(l: LogBlockDoc, draft: LogBlockDoc): boolean {
  const a = l.amrap?.state;
  const d = draft.amrap?.state;
  if (!a || !d || a.startedAt === null || a.startedAt !== d.startedAt || a.laps.length > d.laps.length) return false;
  if (a.endedAt !== null || a.savedAt !== null || l.amrap?.rounds !== a.laps.length) return false;
  const counted = l.exercises.every(
    (e, i) => (e.sets[0]?.actualReps ?? 0) === Math.min(AMRAP_MAX_TOTAL, a.laps.reduce((sum, lap) => sum + (lap.reps[i] ?? 0), 0)),
  );
  return counted && a.laps.every((lap, i) => canon(lap) === canon(d.laps[i]));
}

/**
 * An AMRAP block's rounds, clock, totals and ticks as ONE change (AMRAP plan, PR 2 addition 1): the per-set changes
 * would keep the totals but lose the rounds and the clock. It applies where the copy still has the starting value, or
 * an earlier save of the same clock; anything else there (another tab counted, a clock started again) is a conflict.
 */
function amrapChange(base: LogBlockDoc, draft: LogBlockDoc, at: string): Change {
  const was = amrapValue(base);
  const want = amrapValue(draft);
  const blockOn = (l: WorkoutLogDoc) => l.blocks.find((b) => b.id === draft.id);
  // A draft that lost the AMRAP (read with it unreadable: parseWorkoutLogDocLenient) never saves the loss: held back.
  const lost = !!base.amrap && !draft.amrap;
  return {
    state: (l) => {
      const now = blockOn(l);
      if (!now) return 'same';
      const v = amrapValue(now);
      if (v === want) return 'same';
      if (lost) return 'conflict';
      return v === was || earlierSaveOf(now, draft) ? 'apply' : 'conflict';
    },
    apply: (l) => {
      const sets = new Map(draft.exercises.flatMap((e) => e.sets.map((s) => [s.id, s] as const)));
      const blocks = l.blocks.map((b) =>
        b.id !== draft.id
          ? b
          : {
              ...b,
              amrap: draft.amrap ?? null,
              exercises: b.exercises.map((e) => ({
                ...e,
                sets: e.sets.map((s) => {
                  const d = sets.get(s.id);
                  return d ? { ...s, actualReps: d.actualReps, completedAt: d.completedAt } : s;
                }),
              })),
            },
      );
      return { ...l, blocks, lastActivityAt: at > l.lastActivityAt ? at : l.lastActivityAt, revision: l.revision + 1 };
    },
  };
}

/**
 * One change a device copy made: on another copy it is `apply` (that copy still has the old value), `same` (it has
 * the new one already, or the thing is gone) or `conflict` (it has a third value: changed there since, so it stays).
 */
type Change = { state: (l: WorkoutLogDoc) => 'apply' | 'same' | 'conflict'; apply: LogEdit };

function changes(base: WorkoutLogDoc, draft: WorkoutLogDoc): Change[] {
  const out: Change[] = [];
  const at = draft.lastActivityAt;
  const before = setsById(base);
  // An AMRAP's sets go with its rounds and clock, as one change (amrapChange), never set by set.
  const amrapSets = new Set<string>();
  for (const log of [base, draft]) {
    for (const b of log.blocks) if (isAmrap(b)) for (const e of b.exercises) for (const s of e.sets) amrapSets.add(s.id);
  }
  for (const b of draft.blocks) {
    const old = base.blocks.find((x) => x.id === b.id);
    if (old && (isAmrap(b) || isAmrap(old)) && amrapValue(old) !== amrapValue(b)) out.push(amrapChange(old, b, at));
  }
  for (const { set, exercise } of setsById(draft).values()) {
    const old = before.get(set.id);
    if (!old || !sameExercise(old.exercise, exercise) || amrapSets.has(set.id)) continue;
    /** The set on `l`, or null when it is gone or now belongs to another exercise (swapped, substituted). */
    const on = (l: WorkoutLogDoc) => {
      const now = setsById(l).get(set.id);
      return now && sameExercise(now.exercise, old.exercise) ? now.set : null;
    };
    // Incline is optional on a set (no key on sets from before cardio): no key and null are the same value.
    const v = (x: LogSetDoc, k: (typeof ACTUALS)[number]) => x[k] ?? null;
    for (const k of ACTUALS) {
      if (v(set, k) === v(old.set, k)) continue;
      out.push({
        state: (l) => {
          const now = on(l);
          if (!now) return v(set, k) === v(old.set, k) ? 'same' : setsById(l).has(set.id) ? 'conflict' : 'same';
          return v(now, k) === v(set, k) ? 'same' : v(now, k) === v(old.set, k) ? 'apply' : 'conflict';
        },
        apply: (l) => {
          const next = updateActual(l, set.id, { [k]: set[k] });
          // A weight a swap or Undo worked out there keeps its mark here, so it never pre-fills another set.
          return k === 'actualWeightKg' && next !== l && convertedWeightSetIds(exercise).has(set.id) ? markConvertedWeight(next, set.id) : next;
        },
      });
    }
    if (set.completedAt !== old.set.completedAt) {
      const was = old.set.completedAt;
      const tick = set.completedAt;
      out.push({
        state: (l) => {
          const now = on(l);
          if (!now) return setsById(l).has(set.id) ? 'conflict' : 'same';
          if ((now.completedAt === null) === (tick === null) && (tick === null || instant(now.completedAt) === instant(tick))) return 'same';
          return instant(now.completedAt) === instant(was) ? 'apply' : 'conflict';
        },
        apply: (l) => (tick ? completeSet(l, set.id, tick) : uncompleteSet(l, set.id, at)),
      });
    }
  }
  const oldExercises = exercisesById(base);
  for (const ex of exercisesById(draft).values()) {
    const old = oldExercises.get(ex.id);
    if (!old || old.note === ex.note) continue;
    out.push({
      state: (l) => {
        const now = exercisesById(l).get(ex.id);
        return !now || now.note === ex.note ? 'same' : now.note === old.note ? 'apply' : 'conflict';
      },
      apply: (l) => setExerciseNote(l, ex.id, ex.note, at),
    });
  }
  if (draft.notes !== base.notes) {
    out.push({
      state: (l) => (l.notes === draft.notes ? 'same' : l.notes === base.notes ? 'apply' : 'conflict'),
      apply: (l) => setLogNotes(l, draft.notes, at),
    });
  }
  return out;
}

/**
 * What `draft` (a device's copy of a log) changed since `base` (the server copy it grew from), as log edits that
 * redo each change on any other copy: typed numbers, ticks and unticks, an AMRAP's rounds and clock (one change per
 * AMRAP), the session note and exercise notes. An edit
 * applies only where that copy still has the base value, so with rebaseEdits a device copy whose save was lost
 * merges onto a server copy that moved on (another tab) without overwriting anything changed there since; sets of an
 * exercise swapped since are left alone (draftConflicts says when anything was held back). Changes of shape (sets
 * or exercises added, removed or swapped, a pick) can't be redone this way: they are left out and `complete` is
 * false. Pure.
 */
export function draftEdits(base: WorkoutLogDoc, draft: WorkoutLogDoc): { edits: LogEdit[]; complete: boolean } {
  const edits = changes(base, draft).map((c): LogEdit => (l) => (c.state(l) === 'apply' ? c.apply(l) : l));
  return { edits, complete: shape(draft) === shape(base) };
}

/** The block's AMRAP has no progress at all: not started, no score (the server's copy straight from the plan). */
const untouched = (b: LogBlockDoc) => !b.amrap || (b.amrap.rounds === null && (b.amrap.state?.startedAt ?? null) === null);

/**
 * The phone sends its whole copy (log-sync's push) over a server copy that moved on: an AMRAP there that this copy
 * would overwrite and that is NOT an unfinished earlier save of the same clock (ended, saved or corrected by hand
 * elsewhere, or started again) stays, with its totals and ticks (review 28 Dec, "two tabs or devices"). Not when the
 * server's value is the one in `sent` (what this phone sent: its own older value), and never when it would untick every
 * done set of a finished log (fix round 1). `held` names those blocks, for the usual "not all saved" notice; empty =
 * `local` as it is. Pure.
 */
export function keepServerAmraps(
  local: WorkoutLogDoc,
  server: WorkoutLogDoc,
  sent?: WorkoutLogDoc,
): { log: WorkoutLogDoc; held: string[] } {
  const there = new Map(server.blocks.map((b) => [b.id, b] as const));
  const mine = new Map((sent?.blocks ?? []).map((b) => [b.id, b] as const));
  const held: string[] = [];
  const blocks = local.blocks.map((b) => {
    const s = there.get(b.id);
    if (!s || !b.amrap || !s.amrap || amrapValue(s) === amrapValue(b)) return b;
    if (untouched(s) || earlierSaveOf(s, b)) return b;
    // The server holds what this phone sent (a save whose answer was lost, sent again; a recheck): its own older value.
    const m = mine.get(b.id);
    if (m && amrapValue(m) === amrapValue(s)) return b;
    held.push(b.id);
    const sets = new Map(s.exercises.flatMap((e) => e.sets.map((x) => [x.id, x] as const)));
    return {
      ...b,
      amrap: s.amrap,
      exercises: b.exercises.map((e) => ({
        ...e,
        sets: e.sets.map((x) => {
          const t = sets.get(x.id);
          return t ? { ...x, actualReps: t.actualReps, completedAt: t.completedAt } : x;
        }),
      })),
    };
  });
  if (held.length === 0) return { log: local, held };
  const log = { ...local, blocks };
  // A finished log keeps a done set: a server AMRAP with 0 rounds never unticks the only ones (fix round 1, 28 Dec).
  const anyDone = log.blocks.some((b) => b.exercises.some((e) => e.sets.some((x) => x.completedAt !== null)));
  if (local.status === 'completed' && !anyDone) return { log: local, held: [] };
  return { log, held };
}

/** True when some of `draft`'s changes would be held back on `onto`, because it changed the same thing since. */
export function draftConflicts(base: WorkoutLogDoc, draft: WorkoutLogDoc, onto: WorkoutLogDoc): boolean {
  return changes(base, draft).some((c) => c.state(onto) === 'conflict');
}
