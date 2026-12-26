import { describe, expect, it } from 'vitest';
import { draftEdits } from '../../src/logs/draft-edits';
import { addDropSet, dropPlan } from '../../src/logs/drops';
import { addLoggerDrop, loggerSetValues } from '../../src/logs/logger-v2';
import { activeSwap, addLogDrop, addLogSet, completeSet, removeLogSet, setLogNotes, swapLogExercise, uncompleteSet, undoSwapLogExercise, updateActual } from '../../src/logs/ops';
import { resolveSetValues } from '../../src/logs/prefill';
import { rebaseEdits } from '../../src/logs/rebase';
import { WorkoutLogDoc, parseWorkoutLogDocLenient } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { chooseSubstitute } from '../../src/logs/substitutes';
import { logVolumeKg } from '../../src/logs/summary';
import { formatSideWeight } from '../../src/units/units';
import { addStraightBlock, addSubstitute, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

/**
 * THE table for what a swap does to a weight (total <-> each). Every expected value comes from the product rules, not from
 * what the code did when it was written:
 * 1. A ticked set's total never changes: not on a swap, a swap back, a third exercise, Undo or any order of them.
 * 2. A weight a swap or Undo converted never pre-fills another set or a drop; the coach's planned weight wins, else empty.
 * 3. A weight the client typed is their own number, and carries to the next set as always; but a set ticked on another
 *    exercise before a swap never carries, whatever it weighs or is changed to (last time's number, else empty).
 * 4. A swap drops the coach's planned weight, whatever the new exercise's weight means; Undo or a swap back returns it.
 * 5. No mark (an older build made the swap, or saved over it): a kg equal to the original stays that original; any other
 *    kg converts as normal.
 * Each row runs twice: in memory, and saved and read back after every step.
 */
const T0 = '2026-12-24T10:00:00.000Z';
const T1 = '2026-12-24T10:05:00.000Z';
const BAR: ExercisePick = { id: uuid(), name: 'Barbell Row', trackingType: 'weight_reps', equipment: 'Barbell' };
const BAR2: ExercisePick = { id: uuid(), name: 'Barbell Hack Squat', trackingType: 'weight_reps', equipment: 'Barbell' };
const DB: ExercisePick = { id: uuid(), name: 'Dumbbell Row', trackingType: 'weight_reps', equipment: 'Dumbbell' };
const DB2: ExercisePick = { id: uuid(), name: 'Dumbbell Bench Press', trackingType: 'weight_reps', equipment: 'Dumbbell' };

/** Reps only with dumbbell or kettlebell equipment: stored per side, but its added weight counts once. */
const PLYO: ExercisePick = { id: uuid(), name: 'Plyo Kettlebell Pushups', trackingType: 'reps', equipment: 'Kettlebell' };
const PUSH: ExercisePick = { id: uuid(), name: 'Push-Up', trackingType: 'reps', equipment: null };

type Log = WorkoutLogDoc;
type Step = (l: Log) => Log;
const ex = (l: Log) => l.blocks[0]!.exercises[0]!;
const sid = (l: Log, i: number) => ex(l).sets[i]!.id;
const withEx = (l: Log, e: Log['blocks'][number]['exercises'][number]): Log => ({ ...l, blocks: [{ ...l.blocks[0]!, exercises: [e] }] });

/** Three sets of 8, planned at `kg` (null: the coach planned no weight). */
const plan = (e: ExercisePick, kg: number | null): Log => {
  let d = addStraightBlock(emptyWorkout(uuid, 'W'), e, uuid);
  const b = d.blocks[0]!;
  const x = b.exercises[0]!;
  d = { ...d, blocks: [{ ...b, exercises: [{ ...x, sets: x.sets.map((s) => ({ ...s, targetWeightKg: kg, targetRepsMin: 8, targetRepsMax: 8 })) }] }] };
  return startLogFromWorkout(WorkoutDoc.parse(d), uuid, T0);
};

const type = (kg: number, i = 0): Step => (l) => updateActual(l, sid(l, i), { actualWeightKg: kg, actualReps: 8 });
const tick = (kg: number, i = 0): Step => (l) => completeSet(type(kg, i)(l), sid(l, i), T1);
const untick = (i = 0): Step => (l) => uncompleteSet(l, sid(l, i), T1);
const swap = (to: ExercisePick): Step => (l) => swapLogExercise(l, ex(l).id, to, T1);
const undo: Step = (l) => undoSwapLogExercise(l, ex(l).id, T1);

/** An older build saved the log: it drops every key of the snapshot it doesn't know. */
const oldBuildSaves: Step = (l) => {
  const snap = ex(l).swappedFrom;
  if (!snap) return l;
  const kept: Record<string, unknown> = { ...snap, sets: snap.sets.map((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'converted'))) };
  delete kept.done;
  return withEx(l, { ...ex(l), swappedFrom: kept as never });
};
/** A first swap made by an older build: the new exercise, every number kept as typed, a snapshot without marks. */
const oldBuildSwap = (to: ExercisePick): Step => (l) => {
  const now = oldBuildSaves(swap(to)(l));
  return withEx(now, { ...ex(now), sets: ex(l).sets });
};
/** Tab A (offline) ran `steps` on the log; tab B meanwhile saved a session note. The merge the web page makes on reload. */
const inOtherTab = (...steps: Step[]): Step => (base) => {
  const draft = steps.reduce((l, s) => s(l), base);
  const server = setLogNotes(base, 'From tab B', T1);
  const { edits } = draftEdits(base, draft);
  const out = rebaseEdits(server, edits).doc;
  expect(out.notes).toBe('From tab B');
  return out;
};
const reread: Step = (l) => {
  const r = parseWorkoutLogDocLenient(JSON.parse(JSON.stringify(l)));
  if (!r.success) throw new Error(JSON.stringify(r.error.issues));
  return r.data;
};

type Row = {
  name: string;
  from: ExercisePick;
  /** The coach's planned kg for every set. */
  planned: number | null;
  steps: Step[];
  /** Set 1: what the box shows, what is stored; the session's total (kg x reps, both dumbbells); set 2's pre-fill. */
  shown: string;
  stored: number | null;
  total: number;
  fill: number | null;
};
const row = (name: string, from: ExercisePick, planned: number | null, steps: Step[], shown: string, stored: number | null, total: number, fill: number | null): Row => ({ name, from, planned, steps, shown, stored, total, fill });

const ROWS: Row[] = [
  // Swap there. 100 kg x 8 = 800 whatever it is swapped to.
  row('there: barbell to dumbbells', BAR, null, [tick(100), swap(DB)], '50 kg each', 50, 800, null),
  row('there: barbell to dumbbells, planned 100', BAR, 100, [tick(100), swap(DB)], '50 kg each', 50, 800, null),
  row('there: dumbbells to barbell', DB, null, [tick(50), swap(BAR)], '100 kg', 100, 800, null),
  row('there: same meaning', BAR, 100, [tick(100), swap(BAR2)], '100 kg', 100, 800, null),
  // Back.
  row('back by the picker', BAR, 100, [tick(100), swap(DB), swap(BAR)], '100 kg', 100, 800, 100),
  row('back by the picker, from dumbbells', DB, 50, [tick(50), swap(BAR), swap(DB)], '50 kg each', 50, 800, 50),
  // To a third exercise.
  row('third exercise: back to a total', BAR, null, [tick(100), swap(DB), swap(BAR2)], '100 kg', 100, 800, null),
  row('third exercise: still each', BAR, null, [tick(100), swap(DB), swap(DB2)], '50 kg each', 50, 800, null),
  row('third exercise, then Undo', BAR, 100, [tick(100), swap(DB), swap(DB2), undo], '100 kg', 100, 800, 100),
  // Undo.
  row('Undo', BAR, 100, [tick(100), swap(DB), undo], '100 kg', 100, 800, 100),
  row('Undo of an odd number is exact', BAR, 40, [tick(33.333), swap(DB), swap(DB2), undo], '33.3 kg', 33.333, 266.7, 33.333),
  row('changed after the swap', BAR, 100, [tick(100), swap(DB), type(60)], '60 kg each', 60, 960, null),
  row('changed after the swap, Undo', BAR, 100, [tick(100), swap(DB), type(60), undo], '120 kg', 120, 960, 100),
  row('changed after the swap, Undo, from dumbbells', DB, 50, [tick(50), swap(BAR), type(120), undo], '60 kg each', 60, 960, 50),
  row('changed after the swap, Undo, then typed over', BAR, 100, [tick(100), swap(DB), type(60), undo, type(110)], '110 kg', 110, 880, 110),
  // Undo then swap again.
  row('Undo, swap again', BAR, 100, [tick(100), swap(DB), undo, swap(DB)], '50 kg each', 50, 800, null),
  row('Undo, swap again, Undo', BAR, 100, [tick(100), swap(DB), undo, swap(DB), undo], '100 kg', 100, 800, 100),
  row('changed, Undo, swap to another barbell', BAR, 100, [tick(100), swap(DB), type(60), undo, swap(BAR2)], '120 kg', 120, 960, null),
  row('changed, Undo, another barbell, Undo', BAR, 100, [tick(100), swap(DB), type(60), undo, swap(BAR2), undo], '120 kg', 120, 960, 100),
  row('changed, Undo, swap to dumbbells', BAR, 100, [tick(100), swap(DB), type(60), undo, swap(DB)], '60 kg each', 60, 960, null),
  row('changed, Undo, dumbbells, Undo', BAR, 100, [tick(100), swap(DB), type(60), undo, swap(DB), undo], '120 kg', 120, 960, 100),
  row('changed, Undo, dumbbells, another barbell', BAR, 100, [tick(100), swap(DB), type(60), undo, swap(DB), swap(BAR2)], '120 kg', 120, 960, null),
  // Ticked after the swap: the client's own number until a later swap converts it.
  row('ticked after', BAR, 100, [swap(DB), tick(30)], '30 kg each', 30, 480, 30),
  row('ticked after, Undo', BAR, 100, [swap(DB), tick(30), undo], '60 kg', 60, 480, 100),
  row('ticked after, another barbell', BAR, 100, [swap(DB), tick(30), swap(BAR2)], '60 kg', 60, 480, null),
  row('ticked after, another barbell, Undo', BAR, 100, [swap(DB), tick(30), swap(BAR2), undo], '60 kg', 60, 480, 100),
  row('ticked after, another barbell, Undo, that barbell again', BAR, 100, [swap(DB), tick(30), swap(BAR2), undo, swap(BAR2)], '60 kg', 60, 480, null),
  row('ticked after, another barbell, other dumbbells', BAR, 100, [swap(DB), tick(30), swap(BAR2), swap(DB2)], '30 kg each', 30, 480, null),
  // Not ticked: a typed number is cleared by the swap and comes back with Undo.
  row('typed, not ticked: swap clears it', BAR, null, [type(90), swap(DB)], '-', null, 0, null),
  row('typed, not ticked: Undo brings it back', BAR, null, [type(90), swap(DB), undo], '90 kg', 90, 0, 90),
  row('typed, not ticked: Undo after a third exercise brings it back', BAR, null, [type(90), swap(DB), swap(BAR2), undo], '90 kg', 90, 0, 90),
  row('unticked after the swap, Undo is exact', BAR, null, [tick(33.333), swap(DB), untick(), undo], '33.3 kg', 33.333, 0, 33.333),
  // No mark: the swap was made by an older build (it kept 100, now shown as 100 each).
  row('old build swap, Undo', BAR, 100, [tick(100), oldBuildSwap(DB), undo], '100 kg', 100, 800, 100),
  row('old build swap, back by the picker', BAR, 100, [tick(100), oldBuildSwap(DB), swap(BAR)], '100 kg', 100, 800, 100),
  row('old build swap, Undo, from dumbbells', DB, 50, [tick(50), oldBuildSwap(BAR), undo], '50 kg each', 50, 800, 50),
  row('old build swap, another barbell', BAR, null, [tick(100), oldBuildSwap(DB), swap(BAR2)], '100 kg', 100, 800, null),
  row('old build swap, another barbell, dumbbells', BAR, null, [tick(100), oldBuildSwap(DB), swap(BAR2), swap(DB2)], '50 kg each', 50, 800, null),
  row('old build swap, other dumbbells, Undo', BAR, 100, [tick(100), oldBuildSwap(DB), swap(DB2), undo], '100 kg', 100, 800, 100),
  row('old build swap, the kept number never pre-fills as each', BAR, null, [tick(100), oldBuildSwap(DB), swap(DB2)], '100 kg each', 100, 1600, null),
  row('old build swap, then ticked, Undo', BAR, 100, [oldBuildSwap(DB), tick(30), undo], '60 kg', 60, 480, 100),
  row('old build swap, then ticked, another barbell', BAR, null, [oldBuildSwap(DB), tick(30), swap(BAR2)], '60 kg', 60, 480, null),
  row('old build swap, then ticked, other dumbbells, Undo', BAR, 100, [oldBuildSwap(DB), tick(30), swap(DB2), undo], '60 kg', 60, 480, 100),
  // Mark stripped halfway: this build swapped, then an older build saved.
  row('stripped, nothing else', BAR, null, [tick(100), swap(DB), oldBuildSaves], '50 kg each', 50, 800, null),
  row('stripped, Undo', BAR, 100, [tick(100), swap(DB), oldBuildSaves, undo], '100 kg', 100, 800, 100),
  row('stripped, Undo, from dumbbells', DB, 50, [tick(50), swap(BAR), oldBuildSaves, undo], '50 kg each', 50, 800, 50),
  row('stripped, another barbell', BAR, null, [tick(100), swap(DB), oldBuildSaves, swap(BAR2)], '100 kg', 100, 800, null),
  row('stripped, other dumbbells', BAR, null, [tick(100), swap(DB), oldBuildSaves, swap(DB2)], '50 kg each', 50, 800, null),
  row('stripped, other dumbbells, Undo', BAR, 100, [tick(100), swap(DB), oldBuildSaves, swap(DB2), undo], '100 kg', 100, 800, 100),
  row('stripped after a tick, Undo', BAR, 100, [swap(DB), tick(30), oldBuildSaves, undo], '60 kg', 60, 480, 100),
  row('stripped, Undo, swap again, Undo', BAR, 100, [tick(100), swap(DB), oldBuildSaves, undo, swap(DB), undo], '100 kg', 100, 800, 100),
  // LIMIT, not the rule: the mark is the only trace of a converted number that is not the original's, and the older build
  // removed it. Weight and total are right; the pre-fill takes the 60 or 120 as typed (the rule says 100).
  row('limit: stripped on another barbell, Undo', BAR, 100, [swap(DB), tick(30), swap(BAR2), oldBuildSaves, undo], '60 kg', 60, 480, 60),
  row('limit: stripped after Undo', BAR, 100, [tick(100), swap(DB), type(60), undo, oldBuildSaves], '120 kg', 120, 960, 120),
  // Bodyweight with ADDED weight (+25): it counts like any other weight, so the ticked load stays too.
  // (resolveSetValues never pre-fills a bodyweight exercise; the box's own pre-fill for it is tested below.)
  row('added weight, to a barbell', PUSH, null, [tick(25), swap(BAR)], '25 kg', 25, 200, null),
  row('added weight, to a barbell, Undo', PUSH, null, [tick(25), swap(BAR), undo], '25 kg', 25, 200, null),
  row('added weight, to dumbbells', PUSH, null, [tick(25), swap(DB)], '12.5 kg each', 12.5, 200, null),
  row('added weight, to dumbbells, Undo', PUSH, null, [tick(25), swap(DB), undo], '25 kg', 25, 200, null),
  row('added weight, to dumbbells, back by the picker', PUSH, null, [tick(25), swap(DB), swap(PUSH)], '25 kg', 25, 200, null),
  row('added weight, to dumbbells, a barbell, Undo', PUSH, null, [tick(25), swap(DB), swap(BAR), undo], '25 kg', 25, 200, null),
  row('added weight, to dumbbells, stripped, Undo', PUSH, null, [tick(25), swap(DB), oldBuildSaves, undo], '25 kg', 25, 200, null),
  row('added weight, changed on dumbbells, Undo', PUSH, null, [tick(25), swap(DB), type(20), undo], '40 kg', 40, 320, null),
  row('added weight, not ticked, to dumbbells: cleared', PUSH, null, [type(25), swap(DB)], '-', null, 0, null),
  row('added weight, not ticked, to dumbbells, Undo', PUSH, null, [type(25), swap(DB), undo], '25 kg', 25, 0, null),
  row('added after the swap, Undo to a barbell', BAR, 100, [swap(PUSH), tick(10), undo], '10 kg', 10, 80, 10),
  row('added after the swap, to dumbbells', BAR, 100, [swap(PUSH), tick(10), swap(DB)], '5 kg each', 5, 80, null),
  row('no added weight, to a barbell, Undo', PUSH, null, [swap(BAR), tick(60), undo], '-', null, 0, null),
  // "each" is how these exercises read before any swap too (the stored flag); their load counts once.
  row('kettlebell push-ups, to a barbell', PLYO, null, [tick(20), swap(BAR)], '20 kg', 20, 160, null),
  row('kettlebell push-ups, to a barbell, Undo', PLYO, null, [tick(20), swap(BAR), undo], '20 kg each', 20, 160, null),
  row('kettlebell push-ups, to dumbbells', PLYO, null, [tick(20), swap(DB)], '10 kg each', 10, 160, null),
  row('kettlebell push-ups, to dumbbells, Undo', PLYO, null, [tick(20), swap(DB), undo], '20 kg each', 20, 160, null),
  row('added on kettlebell push-ups, Undo to a barbell', BAR, 100, [swap(PLYO), tick(10), undo], '10 kg', 10, 80, 10),
  row('added but not ticked, Undo to a barbell', BAR, null, [type(100), swap(PUSH), type(10), undo], '100 kg', 100, 0, 100),
  row('added 0, ticked, Undo to a barbell', BAR, null, [tick(100), swap(PUSH), type(0), undo], '100 kg', 100, 800, 100),
  row('push-ups between two weights, Undo', BAR, null, [tick(100), swap(PUSH), swap(DB), undo], '100 kg', 100, 800, 100),
  row('added weight, other push-ups, a barbell, Undo', PUSH, null, [tick(25), swap(PLYO), swap(BAR), undo], '25 kg', 25, 200, null),
  row('no weight stays empty', DB, null, [type(45), swap(PUSH), swap(DB2)], '-', null, 0, null),
  // Two tabs: the other tab's copy is merged on.
  row('two tabs: swap, change, Undo', BAR, 100, [tick(100), inOtherTab(swap(DB), type(60), undo)], '120 kg', 120, 960, 100),
  row('two tabs: swap, tick, Undo', BAR, 100, [inOtherTab(swap(DB), tick(30), undo)], '60 kg', 60, 480, 100),
  row('two tabs: swap, change, Undo; then swap again and Undo', BAR, 100, [tick(100), inOtherTab(swap(DB), type(60), undo), swap(DB), undo], '120 kg', 120, 960, 100),
  row('two tabs: on a swapped exercise, there and back', BAR, null, [tick(100), swap(DB), inOtherTab(swap(BAR2), type(130), swap(DB))], '65 kg each', 65, 1040, null),
  row('two tabs: on a swapped exercise, then Undo', BAR, 100, [tick(100), swap(DB), inOtherTab(swap(BAR2), type(130), swap(DB)), undo], '130 kg', 130, 1040, 100),
  row('two tabs: stripped swap, the other tab ticks, Undo', BAR, 100, [tick(100), oldBuildSwap(DB), inOtherTab(tick(30, 2)), undo], '100 kg', 100, 1280, 100),
  row('two tabs: their own number stays their own', BAR, 100, [tick(100), inOtherTab(swap(DB), undo, type(110))], '110 kg', 110, 880, 110),
];

const see = (l: Log) => {
  const e = ex(l);
  const kg = e.sets[0]!.actualWeightKg;
  return { shown: kg === null ? '-' : formatSideWeight(kg, 'kg', e.weightPerSide, true), stored: kg, total: logVolumeKg(l), fill: resolveSetValues(e, sid(l, 1), []).weightKg };
};

describe('what a swap does to a weight, row by row', () => {
  for (const r of ROWS) {
    for (const [how, between] of [['in memory', (l: Log) => l], ['saved and read back each step', reread]] as const) {
      it(`${r.name} (${how})`, () => {
        const out = r.steps.reduce((l, s) => between(s(l)), plan(r.from, r.planned));
        expect(see(out)).toEqual({ shown: r.shown, stored: r.stored, total: r.total, fill: r.fill });
        const parsed = WorkoutLogDoc.safeParse(out);
        expect(parsed.success).toBe(true);
      });
    }
  }
});

describe('added weight on a bodyweight exercise, in the box of the next set', () => {
  const box = (steps: Step[]) => {
    const l = steps.reduce((x, s) => reread(s(x)), plan(PUSH, null));
    return loggerSetValues(ex(l), sid(l, 1), [], 'kg').weightKg;
  };
  it('comes back with Undo, and a converted one never carries over', () => {
    expect(box([tick(25)])).toBe(25);
    expect(box([tick(25), swap(BAR), undo])).toBe(25);
    expect(box([tick(25), swap(DB), undo])).toBe(25);
    expect(box([tick(25), swap(DB)])).toBeNull();
    expect(box([tick(25), swap(DB), type(20), undo])).toBeNull();
    expect(box([swap(BAR), tick(60), undo])).toBeNull();
  });
});

describe('every order of swaps, Undo and saves by an older build', () => {
  const MOVES: [string, Step][] = [['dumbbells', swap(DB)], ['other dumbbells', swap(DB2)], ['barbell', swap(BAR)], ['other barbell', swap(BAR2)], ['Undo', undo], ['old build saves', oldBuildSaves]];
  /** The set's load: kg x 2 for a pair of dumbbells, to the 3 decimals a log keeps. */
  const load = (l: Log, i: number) => ex(l).sets[i]!.actualWeightKg! * (ex(l).weightPerSide ? 2 : 1);

  it('never changes the load of a ticked set, and never pre-fills a converted number (up to 5 moves)', () => {
    let seen = 0;
    const walk = (l: Log, loads: number[], path: string[]) => {
      seen += 1;
      loads.forEach((kg, i) => expect(load(l, i), path.join(' > ')).toBeCloseTo(kg, 2));
      // Ticked on the barbell at 101 and on dumbbells at 31: on the other kind both are converted, so nothing carries.
      // (Not after an older build saved: a converted total then looks like a typed one, see the "limit" rows.)
      const fill = resolveSetValues(ex(l), sid(l, 2), []).weightKg;
      if (!path.includes('old build saves')) expect(ex(l).weightPerSide ? [null, 31] : [null, 101], path.join(' > ')).toContain(fill);
      if (path.length >= 5) return;
      for (const [name, move] of MOVES) walk(move(l), loads, [...path, name]);
      // Set 2 ticked once, the first time dumbbells are on.
      if (loads.length === 1 && ex(l).weightPerSide) walk(tick(31, 1)(l), [...loads, 62], [...path, 'tick 31']);
    };
    walk(tick(101)(plan(BAR, null)), [101], []);
    expect(seen).toBeGreaterThan(9000);
    // Over 9,000 logs, each checked: 2 to 3 s on GitHub, 5.2 s when its machine was slow (the default limit is 5 s).
  }, 60_000);
});

describe('drop sets under a converted weight start empty, by every button', () => {
  const ADD: [string, (l: Log, i: number, id: string) => Log][] = [
    ['addDropSet', (l, i, id) => addDropSet(l, ex(l).id, sid(l, i), id, 'kg', [], T1)],
    ['addLoggerDrop', (l, i, id) => addLoggerDrop(l, ex(l).id, sid(l, i), id, 'kg', [], T1)],
    ['addLogDrop', (l, i, id) => addLogDrop(l, ex(l).id, sid(l, i), () => id, T1)],
  ];
  /** name, exercise, steps, total before = after, the drop's kg from the 75% buttons and from the bare one (its pre-fill). */
  const DROPS: [string, ExercisePick, Step[], number, number | null, number | null][] = [
    ['after a swap', BAR, [tick(100), swap(DB)], 800, null, null],
    ['after a swap, from dumbbells', DB, [tick(50), swap(BAR)], 800, null, null],
    ['after Undo of a changed set', BAR, [tick(100), swap(DB), type(60), undo], 960, null, null],
    ['after a third exercise', BAR, [swap(DB), tick(30), swap(BAR2)], 480, null, null],
    ['mark stripped', BAR, [tick(100), swap(DB), oldBuildSaves], 800, null, null],
    ['old build swap', BAR, [tick(100), oldBuildSwap(DB)], 1600, null, null],
    ['two tabs', BAR, [tick(100), inOtherTab(swap(DB), type(60), undo)], 960, null, null],
    ['their own number, ticked after', BAR, [swap(DB), tick(40)], 640, 30, 40],
    ['the original after a clean Undo', BAR, [tick(100), swap(DB), undo], 800, 75, 100],
  ];
  for (const [name, from, steps, total, dropped, bare] of DROPS) {
    for (const [button, add] of ADD) {
      it(`${name} (${button})`, () => {
        const l = steps.reduce((x, s) => reread(s(x)), plan(from, null));
        const id = uuid();
        const out = add(l, 0, id);
        const drop = ex(out).sets.find((s) => s.id === id)!;
        expect(drop.setType).toBe('drop');
        expect(drop.actualWeightKg).toBe(button === 'addLogDrop' ? null : dropped);
        expect(resolveSetValues(ex(out), id, []).weightKg).toBe(button === 'addLogDrop' ? bare : dropped);
        expect(logVolumeKg(out)).toBe(total);
      });
    }
  }

  it('a drop done before the swap is converted with its set, and the next drop under it starts empty', () => {
    let l = tick(100)(plan(BAR, null));
    l = addDropSet(l, ex(l).id, sid(l, 0), uuid(), 'kg', [], T1);
    l = completeSet(l, sid(l, 1), T1);
    const total = logVolumeKg(l);
    expect(total).toBe(1400);
    l = swap(DB)(l);
    expect(ex(l).sets.slice(0, 2).map((s) => s.actualWeightKg)).toEqual([50, 37.5]);
    expect(logVolumeKg(l)).toBe(total);
    expect(dropPlan(ex(l), sid(l, 0), 'kg', [])?.weightKg).toBeNull();
    l = undo(l);
    expect(ex(l).sets.slice(0, 2).map((s) => s.actualWeightKg)).toEqual([100, 75]);
    expect(logVolumeKg(l)).toBe(total);
  });

  it('a set of 0 kg still has nothing to drop from', () => {
    const l = swap(DB)(tick(0)(plan(BAR, null)));
    expect(dropPlan(ex(l), sid(l, 0), 'kg', [])).toBeNull();
  });
});

describe('marks never make the snapshot unreadable', () => {
  it('sets removed and added over many swaps: at most one mark per set there is, and Undo still works', () => {
    let l = plan(BAR, 100);
    for (let round = 0; round < 12; round++) {
      while (ex(l).sets.length < 30) l = addLogSet(l, ex(l).id, uuid, T1);
      l = ex(l).sets.reduce((x, _s, i) => tick(20 + round + i, i)(x), l);
      l = reread(swap(round % 2 === 0 ? DB : BAR2)(l));
      for (let k = 0; k < 20; k++) l = removeLogSet(l, ex(l).id, sid(l, 5), T1);
    }
    while (ex(l).sets.length < 30) l = addLogSet(l, ex(l).id, uuid, T1);
    l = reread(swap(DB2)(l));
    const ids = new Set(ex(l).sets.map((s) => s.id));
    expect(ex(l).swappedFrom!.done!.every((d) => ids.has(d.setId))).toBe(true);
    expect(ex(l).swappedFrom!.done!.length).toBeLessThanOrEqual(30);
    expect(activeSwap(ex(l))?.exerciseName).toBe('Barbell Row');
    expect(ex(undo(l)).exerciseName).toBe('Barbell Row');
  });

  it('a set deleted and put back keeps its mark while nothing else was swapped', () => {
    const l = swap(DB)(tick(100)(plan(BAR, null)));
    const gone = removeLogSet(l, ex(l).id, sid(l, 0), T1);
    expect(ex(gone).swappedFrom!.done!.map((d) => d.setId)).toEqual([sid(l, 0)]);
  });
});

describe('the mark left by Undo is never mistaken for a swap', () => {
  it("choosing the coach's substitute afterwards shows no swap to undo", () => {
    let d = addStraightBlock(emptyWorkout(uuid, 'W'), BAR, uuid);
    d = addSubstitute(d, d.blocks[0]!.id, d.blocks[0]!.exercises[0]!.id, DB2, uuid);
    let l = startLogFromWorkout(WorkoutDoc.parse(d), uuid, T0);
    l = undo(type(20)(swap(DB)(l)));
    expect(ex(l).sets[0]!.actualWeightKg).toBe(40);
    l = chooseSubstitute(l, ex(l).id, ex(l).substituteOptions[1]!.substituteId, uuid, T1);
    expect(ex(l).exerciseName).toBe('Dumbbell Bench Press');
    expect(activeSwap(ex(l))).toBeNull();
    // Null, not absent: the server keeps its copy when the key is left out.
    expect(ex(l).swappedFrom).toBeNull();
  });
});
