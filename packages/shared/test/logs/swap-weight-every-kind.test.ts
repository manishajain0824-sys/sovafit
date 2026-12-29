import { beforeEach, describe, expect, it } from 'vitest';
import { TRACKING_TYPES } from '../../src/exercises/tracking';
import type { TrackingType } from '../../src/exercises/tracking';
import { completeSet, swapLogExercise, undoSwapLogExercise, updateActual } from '../../src/logs/ops';
import { parseWorkoutLogDocLenient } from '../../src/logs/schema';
import type { LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { resolveSetValues } from '../../src/logs/prefill';
import { startLogFromWorkout } from '../../src/logs/start';
import { countsTowardVolume, setLiftedKg } from '../../src/logs/volume';
import { addStraightBlock, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { showsWeightPerSide } from '../../src/workouts/measurements';
import { WorkoutDoc } from '../../src/workouts/schema';
import { targetFieldsFor } from '../../src/workouts/targets';
import { uuid } from './fixture';

/**
 * GENERATED: every kind of exercise (tracking type x the stored per-side flag) swapped to every other, and on to every
 * third, with every state a set can be in. Always true, whatever the kinds:
 * 1. a ticked set keeps its load, and its lifted total, whenever the new exercise uses weight (nothing doubles or halves);
 * 2. Undo without edits gives back exactly the original, after one swap, two swaps, and two Undos;
 * 3. an empty weight stays empty;
 * 4. Undo after an edit keeps the load typed since; on an exercise that measures no weight only a set ticked with a
 *    weight above 0 does, and any other set gets the original weight back.
 * What the rules don't cover yet is in KNOWN, and listed by the test: never skipped in silence.
 */
type Kind = { type: TrackingType; flag: boolean };
const KINDS: Kind[] = TRACKING_TYPES.flatMap((type) => [false, true].map((flag) => ({ type, flag })));
const nameOf = (k: Kind) => `${k.type}${k.flag ? '+side' : ''}`;
const PICKS = new Map(KINDS.map((k) => [k, { id: uuid(), name: `Kind ${nameOf(k)}`, trackingType: k.type, equipment: k.flag ? 'Dumbbell' : 'Barbell' } satisfies ExercisePick]));
/** A second exercise of the same kind, so that a kind is also swapped to itself. */
const PICKS2 = new Map(KINDS.map((k) => [k, { ...PICKS.get(k)!, id: uuid(), name: `Other ${nameOf(k)}` }]));

const usesWeight = (k: Kind) => targetFieldsFor(k.type).includes('weight');
/** A reps-only exercise has no weight of its own, but a client can log added weight on it. */
const takesAdded = (k: Kind) => k.type === 'reps';
const T0 = '2026-12-24T10:00:00.000Z';
const T1 = '2026-12-24T10:05:00.000Z';

const STATES = ['ticked 80', 'ticked drop 60', 'ticked 0', 'ticked empty', 'typed 62.5', 'typed 0', 'empty'] as const;
const KG = [80, 60, 0, null, 62.5, 0, null];

const ex = (l: WorkoutLogDoc): LogExerciseDoc => l.blocks[0]!.exercises[0]!;
const start = (k: Kind): WorkoutLogDoc => {
  const doc = addStraightBlock(emptyWorkout(uuid, 'W'), PICKS.get(k)!, uuid);
  const log = startLogFromWorkout(WorkoutDoc.parse(doc), uuid, T0);
  const f = targetFieldsFor(k.type);
  const e = ex(log);
  const blank = e.sets[0]!;
  const sets = STATES.map((state, i): LogSetDoc => ({
    ...blank,
    id: uuid(),
    setType: i === 1 ? 'drop' : 'normal',
    target: { ...blank.target, repsMin: f.includes('reps') ? 8 : null, repsMax: f.includes('reps') ? 10 : null, weightKg: f.includes('weight') ? 70 : null, durationS: f.includes('duration') ? 45 : null, distanceM: f.includes('distance') ? 40 : null },
    actualReps: f.includes('reps') ? 8 : null,
    actualWeightKg: usesWeight(k) || takesAdded(k) ? KG[i]! : null,
    actualDurationS: f.includes('duration') ? 30 : null,
    actualDistanceM: f.includes('distance') ? 20 : null,
    ...(f.includes('incline') ? { actualInclinePct: 3 } : {}),
    ...(f.includes('level') ? { actualLevel: 5 } : {}),
    completedAt: state.startsWith('ticked') ? T0 : null,
  }));
  return { ...log, blocks: [{ ...log.blocks[0]!, exercises: [{ ...e, weightPerSide: k.flag, sets }] }] };
};
const freeze = <V>(v: V): V => {
  if (v !== null && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) freeze(x);
  }
  return v;
};
/**
 * Saved and read again, as the app does. Many swaps end in the same log, and reading one is most of the time, so each
 * distinct saved text is read once. (Frozen: a swap that changed the log it was given would fail here.)
 */
const readBefore = new Map<string, WorkoutLogDoc>();
const reread = (l: WorkoutLogDoc): WorkoutLogDoc => {
  const saved = JSON.stringify(l);
  const before = readBefore.get(saved);
  if (before) return before;
  const r = parseWorkoutLogDocLenient(JSON.parse(saved));
  if (!r.success) throw new Error(JSON.stringify(r.error.issues));
  readBefore.set(saved, freeze(r.data));
  return r.data;
};
const swap = (l: WorkoutLogDoc, to: ExercisePick) => reread(swapLogExercise(l, ex(l).id, to, T1));
const undo = (l: WorkoutLogDoc) => reread(undoSwapLogExercise(l, ex(l).id, T1));
/** What was lifted, whatever the number means: a pair of dumbbells is twice the entry. */
const load = (e: LogExerciseDoc, kg: number) => kg * (showsWeightPerSide(e) ? 2 : 1);
const near = (a: number, b: number) => Math.abs(a - b) < 0.002;

const failures = new Map<string, { n: number; first: string }>();
const known = new Map<string, number>();
const fail = (what: string, where: string) => {
  const f = failures.get(what);
  if (f) f.n += 1;
  else failures.set(what, { n: 1, first: where });
};
const note = (what: string) => known.set(what, (known.get(what) ?? 0) + 1);
const KNOWN = {
  /** By design, as always: 80 kg on a barbell is not 80 kg added to a push-up. */
  toReps: 'a weight is dropped on a reps-only exercise until Undo',
};

const checkSwap = (from: LogExerciseDoc, to: LogExerciseDoc, original: LogExerciseDoc, kFrom: Kind, kTo: Kind, where: string) => {
  from.sets.forEach((a, i) => {
    const b = to.sets[i]!;
    const at = `${where}: ${STATES[i]} ${a.actualWeightKg} -> ${b.actualWeightKg}`;
    const first = original.sets[i]!.actualWeightKg;
    if (a.actualWeightKg === null) {
      // Only a set not ticked may fill again, with the original's own load (cleared on the way).
      const back = a.completedAt === null && first !== null && b.actualWeightKg !== null && near(load(to, b.actualWeightKg), load(original, first));
      if (b.actualWeightKg !== null && !back) fail('an empty weight got a number', at);
      return;
    }
    if (a.completedAt === null) {
      if (b.actualWeightKg !== null && !near(load(to, b.actualWeightKg), load(from, a.actualWeightKg))) fail('a typed weight changed its load', at);
      return;
    }
    if (!usesWeight(kTo)) {
      // Two reps-only exercises both take the body's added weight: it stays as typed (follow-up 5, 25 Dec 2026).
      if (takesAdded(kFrom) && takesAdded(kTo)) {
        if (b.actualWeightKg !== a.actualWeightKg) fail('an added weight did not stay on another reps-only exercise', at);
      } else if (b.actualWeightKg !== null) fail('a weight on an exercise without weight', at);
      else if (a.actualWeightKg > 0 && takesAdded(kTo)) note(KNOWN.toReps);
      return;
    }
    if (b.actualWeightKg === null || !near(load(to, b.actualWeightKg), load(from, a.actualWeightKg))) fail('a ticked set changed its load', at);
    if (countsTowardVolume(from) && countsTowardVolume(to) && Math.abs(setLiftedKg(from, a) - setLiftedKg(to, b)) > 0.02) fail('a ticked set changed its lifted total', at);
  });
};
const checkUndone = (now: LogExerciseDoc, original: LogExerciseDoc, where: string) => {
  for (const key of ['exerciseId', 'trackingType', 'weightPerSide', 'swappedFromExerciseId', 'eachSide', 'tempo'] as const) if (JSON.stringify(now[key]) !== JSON.stringify(original[key])) fail(`Undo changed ${key}`, where);
  original.sets.forEach((s, i) => {
    const b = now.sets[i]!;
    for (const key of ['actualWeightKg', 'actualReps', 'actualDurationS', 'actualDistanceM', 'actualInclinePct', 'actualLevel', 'completedAt', 'setType', 'target'] as const)
      if (JSON.stringify(b[key] ?? null) !== JSON.stringify(s[key] ?? null)) fail(`Undo changed ${key}`, `${where}: ${STATES[i]} ${JSON.stringify(s[key])} -> ${JSON.stringify(b[key])}`);
  });
};

describe('every kind of exercise swapped to every other', () => {
  beforeEach(() => {
    failures.clear();
    known.clear();
    readBefore.clear();
  });
  it.each(KINDS.map((a) => [nameOf(a), a] as const))('from %s: keeps every load, and Undo gives back exactly the original', (_name, a) => {
    const base = reread(start(a));
    const again = { ...PICKS.get(a)!, id: uuid() };
    for (const b of KINDS) {
      const there = swap(base, PICKS2.get(b)!);
      checkSwap(ex(base), ex(there), ex(base), a, b, `${nameOf(a)} > ${nameOf(b)}`);
      // Set 7 is empty: only a set done on the exercise as it is may pre-fill it.
      const last = ex(there).sets[6]!;
      const fill = usesWeight(b) ? resolveSetValues({ ...ex(there), sets: ex(there).sets.filter((_, i) => i === 0 || i === 6) }, last.id, []).weightKg : null;
      if (fill !== null) fail('a set done before the swap pre-fills', `${nameOf(a)} > ${nameOf(b)}: ${fill}`);
      const back = undo(there);
      checkUndone(ex(back), ex(base), `${nameOf(a)} > ${nameOf(b)} > Undo`);
      checkUndone(ex(undo(swap(back, PICKS2.get(b)!))), ex(base), `${nameOf(a)} > ${nameOf(b)} > Undo > ${nameOf(b)} > Undo`);
      checkUndone(ex(swap(there, PICKS.get(a)!)), ex(base), `${nameOf(a)} > ${nameOf(b)} > back by the picker`);

      // Undo after an edit of a set that had a weight, and of one that had none.
      if (usesWeight(b) || takesAdded(b)) {
        for (const i of [0, 4, 6]) {
          for (const kg of [0, 40]) {
            for (const tick of [true, false]) {
              const id = ex(there).sets[i]!.id;
              let l = updateActual(there, id, { actualWeightKg: kg });
              if (tick) l = completeSet(l, id, T1);
              const ticked = ex(l).sets[i]!.completedAt !== null;
              const got = ex(undo(l)).sets[i]!.actualWeightKg;
              const was = ex(base).sets[i]!.actualWeightKg;
              // A reps-only original takes a weight only for a set that had added weight.
              // On an exercise that measures weight a number typed since is kept, ticked or not.
              const keeps = (usesWeight(b) || (ticked && kg > 0)) && (usesWeight(a) || (takesAdded(a) && was !== null));
              const want = keeps ? load(ex(l), kg) : was === null ? null : load(ex(base), was);
              if (got === null ? want !== null : want === null || !near(load(ex(base), got), want)) fail(keeps ? 'Undo lost the load of an edited, ticked set' : 'Undo did not restore the original weight', `${nameOf(a)} > ${nameOf(b)}: ${STATES[i]}, then ${kg} ${ticked ? 'ticked' : 'not ticked'} > Undo gives ${got}, not ${want} (load)`);
            }
          }
        }
      }

      for (const c of KINDS) {
        const third = swap(there, PICKS.get(c)!.id === ex(base).exerciseId ? again : PICKS.get(c)!);
        const where = `${nameOf(a)} > ${nameOf(b)} > ${nameOf(c)}`;
        checkSwap(ex(there), ex(third), ex(base), b, c, where);
        const undone = undo(third);
        checkUndone(ex(undone), ex(base), `${where} > Undo`);
        if (undo(undone) !== undone && JSON.stringify(ex(undo(undone))) !== JSON.stringify(ex(undone))) fail('a second Undo changed something', where);
      }
    }
    expect([...failures].map(([what, f]) => `${what}: ${f.n} times, first ${f.first}`)).toEqual([]);
    // Nothing else is let through: exactly these, and they really happen from every kind that can hold a weight.
    expect([...known.keys()].sort()).toEqual(usesWeight(a) || takesAdded(a) ? [KNOWN.toReps] : []);
  }, 60_000);
});
