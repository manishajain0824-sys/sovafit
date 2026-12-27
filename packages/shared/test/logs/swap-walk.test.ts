import { afterEach, describe, expect, it, vi } from 'vitest';
import { completeSet, swapLogExercise, uncompleteSet, undoSwapLogExercise, updateActual } from '../../src/logs/ops';
import { WorkoutLogDoc as StrictLog, parseWorkoutLogDocLenient } from '../../src/logs/schema';
import type { LogExerciseDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { doneBeforeSwapSetIds } from '../../src/logs/swap-weight';
import { setLiftedKg } from '../../src/logs/volume';
import { addStraightBlock, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

/**
 * THE WALK. Every path of 1 to 3 swaps over a barbell, a machine and two assisted exercises, one set ticked at every
 * step (or never), with the weight typed at the start, at the tick or not at all, corrected at any later step or not,
 * then back by the picker and by Undo. Each step is saved and re-read.
 *
 * One rule: a number never counts for a kind (help or load) it wasn't entered on. The expected values come from the
 * small record kept HERE of which kind of exercise each number was entered on; no code of swap-weight.ts is used.
 * Allowed exceptions, asserted: a load ticked on a plain exercise and shown on an assisted one keeps its kg and counts 0
 * there; Undo (not the picker) makes every same-kind set count for the original; a ticked set whose number was entered
 * on the other kind comes back empty, never the original's own.
 */
type Kind = 'load' | 'help';
type Ex = { pick: ExercisePick; kind: Kind };
const mk = (name: string, equipment: string, kind: Kind): Ex => ({ pick: { id: uuid(), name, trackingType: 'weight_reps', equipment }, kind });
const EXS = [mk('Barbell Squat', 'Barbell', 'load'), mk('Seated Row', 'Machine', 'load'), mk('Assisted Pull-Up', 'Machine', 'help'), mk('Assisted Dip', 'Machine', 'help')];
const NUMBERS: [string, number[]][] = [
  ['distinct', [62.5, 47.5, 33, 21]],
  ['60/30', [60, 30, 60, 30]],
  ['30/30', [30, 30, 30, 30]],
  ['40/80', [40, 80, 40, 80]],
];
const T = (m: number) => `2026-12-24T10:${String(m).padStart(2, '0')}:00.000Z`;
const REPS = 5;
const ex = (l: ReturnType<typeof start>): LogExerciseDoc => l.blocks[0]!.exercises[0]!;
/** Freezes a document all the way down: it is shared by many walks, so an op that changed its input would throw here. */
function freeze<T>(v: T): T {
  if (typeof v === 'object' && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) freeze(x);
  }
  return v;
}
/**
 * Saved and read again, as the app does. The walks reach the same few thousand documents over and over, and checking one
 * against the schemas is nearly all of the time, so each distinct saved text is checked and parsed once.
 */
const readBefore = new Map<string, unknown>();
function reread<L extends ReturnType<typeof start>>(l: L): L {
  const saved = JSON.stringify(l);
  const before = readBefore.get(saved);
  if (before !== undefined) return before as L;
  const raw: unknown = JSON.parse(saved);
  expect(StrictLog.safeParse(raw).success).toBe(true);
  const r = parseWorkoutLogDocLenient(raw);
  if (!r.success) throw new Error(JSON.stringify(r.error.issues));
  readBefore.set(saved, freeze(r.data));
  return r.data as L;
}
function start(from: Ex) {
  const l = startLogFromWorkout(WorkoutDoc.parse(addStraightBlock(emptyWorkout(uuid, 'W'), from.pick, uuid)), uuid, T(0));
  return { ...l, blocks: [{ ...l.blocks[0]!, exercises: [{ ...l.blocks[0]!.exercises[0]!, sets: [l.blocks[0]!.exercises[0]!.sets[0]!] }] }] };
}
type Log = ReturnType<typeof start>;
/** One starting log per exercise (same ids every time), so walks that begin alike reach the same documents. */
const starts = new Map<string, Log>();
function startOf(from: Ex): Log {
  const l = starts.get(from.pick.id) ?? freeze(start(from));
  starts.set(from.pick.id, l);
  return l;
}

type Weighing = 'none' | 'start' | 'tick';
type Scenario = { tickAt: number | null; weighing: Weighing; correctAt: number | null; typeAt: number; retickAt?: number | null; clearAt?: number | null };

/** The record kept here: the number on the set and the kind of exercise it was entered on. */
type Num = { kg: number; kind: Kind } | null;
type Seen = { kg: number | null; total: number; best: number };

function observe(l: Log): Seen & { exerciseId: string } {
  const e = ex(l);
  const s = e.sets[0]!;
  const skip = doneBeforeSwapSetIds(e);
  const lifted = s.completedAt === null ? 0 : setLiftedKg(e, s);
  return { exerciseId: e.exerciseId, kg: s.actualWeightKg, total: lifted, best: s.completedAt === null || skip.has(s.id) || lifted === 0 ? 0 : (s.actualWeightKg ?? 0) };
}

/** Runs one scenario on the real code and on the record; returns the differences. */
function walk(path: Ex[], sc: Scenario, nums: number[], back: 'picker' | 'undo'): string[] {
  const out: string[] = [];
  const at = (label: string, got: ReturnType<typeof observe>, want: Seen) => {
    if (got.kg !== want.kg || got.total !== want.total || got.best !== want.best) out.push(`${label}: got ${JSON.stringify([got.kg, got.total, got.best])} want ${JSON.stringify([want.kg, want.total, want.best])}`);
  };
  let log = startOf(path[0]!);
  const setId = ex(log).sets[0]!.id;
  const origin = path[0]!;
  let num: Num = null;
  let origOwn: Num = null;
  let ticked = false;
  let tickEx = '';
  let tickKind: Kind = origin.kind;
  log = updateActual(log, setId, { actualReps: REPS });
  const type = (step: number, e: Ex) => {
    log = reread(updateActual(log, setId, { actualWeightKg: nums[step]!, actualReps: REPS }));
    num = { kg: nums[step]!, kind: e.kind };
  };
  const tick = (step: number, e: Ex) => {
    log = reread(completeSet(log, setId, T(30 + step)));
    ticked = true;
    tickEx = e.pick.id;
    tickKind = e.kind;
  };
  const stepWork = (step: number, e: Ex) => {
    if (step === 0 && sc.weighing === 'start' && sc.tickAt !== 0) {
      type(0, e);
      origOwn = num;
    }
    if (sc.tickAt === null && sc.weighing !== 'none' && step === sc.typeAt && !(step === 0 && sc.weighing === 'start')) type(step, e);
    if (sc.tickAt === step) {
      if (sc.weighing !== 'none') {
        if (!(sc.weighing === 'start' && step > 0)) type(step, e);
        if (step === 0) origOwn = num;
      }
      tick(step, e);
    }
    // Untick, then tick again here: the tick (and where it was done) is this exercise's now; a number still held is
    // an unticked number again for a moment, so it belongs to the exercise it is on.
    if (ticked && sc.retickAt === step) {
      log = reread(uncompleteSet(log, setId, T(40 + step)));
      if (num !== null) num = { kg: num.kg, kind: e.kind };
      tick(step, e);
    }
    // An emptied weight on a ticked set stays empty, whatever the original had.
    if (ticked && sc.clearAt === step) {
      log = reread(updateActual(log, setId, { actualWeightKg: null }));
      num = null;
      origOwn = null;
    }
    if (ticked && sc.correctAt === step && step > (sc.tickAt ?? 99)) {
      log = reread(updateActual(log, setId, { actualWeightKg: nums[step]! }));
      num = { kg: nums[step]!, kind: e.kind };
      tickKind = e.kind;
    }
  };
  /** The one rule, as kept here: what a number becomes on an exercise of kind `to`. */
  const settle = (n: Num, to: Kind): Num => (n === null || n.kind === to || (to === 'help' && n.kind === 'load' && ticked) ? n : null);
  const want = (e: Ex, n: Num, mode: 'there' | 'undo' | 'picker'): Seen => {
    const counts = ticked && n !== null && e.kind === 'load';
    const sameEx = mode === 'undo' || tickEx === e.pick.id;
    return { kg: n?.kg ?? null, total: counts ? n.kg * REPS : 0, best: counts && sameEx ? n.kg : 0 };
  };
  stepWork(0, origin);
  for (let i = 1; i < path.length; i++) {
    const e = path[i]!;
    log = reread(swapLogExercise(log, ex(log).id, e.pick, T(5 + i)));
    if (path[i - 1] === origin) origOwn = num; // leaving the original (again): a fresh copy of it is kept
    if (e === origin) {
      let b: Num = num !== null && num.kind === origin.kind ? num : null;
      if (b === null && origOwn !== null && (!ticked || tickKind === origin.kind)) b = origOwn;
      num = b;
    } else num = settle(num, e.kind);
    at(`swap ${i} to ${e.pick.name}`, observe(log), want(e, num, 'there'));
    stepWork(i, e);
    at(`after step ${i}`, observe(log), want(e, num, 'there'));
  }
  const cur = path[path.length - 1]!;
  void cur;
  log = reread(back === 'undo' ? undoSwapLogExercise(log, ex(log).id, T(50)) : swapLogExercise(log, ex(log).id, { ...origin.pick }, T(50)));
  if (cur === origin) return out; // already back
  // Back on the original a number must be of ITS kind: the shown-on-assisted exception is for swaps forward only.
  let n2: Num = num !== null && num.kind === origin.kind ? num : null;
  if (n2 === null && origOwn !== null && (!ticked || tickKind === origin.kind)) n2 = origOwn;
  at(`back by ${back}`, observe(log), want(origin, n2, back));
  return out;
}

function scenarios(k: number): Scenario[] {
  const out: Scenario[] = [];
  const steps = Array.from({ length: k + 1 }, (_, i) => i);
  for (const tickAt of [null, ...steps]) {
    for (const weighing of ['none', 'start', 'tick'] as const) {
      if (weighing === 'tick' && tickAt === null) continue;
      if (weighing === 'start' && tickAt === 0) continue; // the same as 'tick' at step 0
      for (const correctAt of [null, ...(tickAt === null ? [] : steps.filter((s) => s > tickAt))]) {
        if (tickAt === null && weighing !== 'none') for (const typeAt of steps) out.push({ tickAt, weighing, correctAt, typeAt });
        else {
          out.push({ tickAt, weighing, correctAt, typeAt: 0 });
          if (tickAt === null) continue;
          const later = steps.filter((s) => s > tickAt);
          for (const retickAt of later) out.push({ tickAt, weighing, correctAt, typeAt: 0, retickAt });
          if (correctAt === null) for (const clearAt of later) out.push({ tickAt, weighing, correctAt, typeAt: 0, clearAt });
        }
      }
    }
  }
  return out;
}

function paths(): Ex[][] {
  const out: Ex[][] = [];
  const extend = (p: Ex[]) => {
    if (p.length > 1) out.push(p);
    if (p.length === 4) return;
    for (const e of EXS) if (p[p.length - 1] !== e) extend([...p, e]);
  };
  for (const s of EXS) extend([s]);
  return out;
}

describe('the allowed exceptions, one by one', () => {
  const [bar, , assisted] = [EXS[0]!, EXS[1]!, EXS[2]!];
  const tickedBar = () => {
    let l = start(bar);
    const id = ex(l).sets[0]!.id;
    l = completeSet(updateActual(l, id, { actualWeightKg: 60, actualReps: REPS }), id, T(1));
    return { l, id };
  };
  it('a barbell-ticked set shown on an assisted exercise keeps its kg and counts 0 there', () => {
    const { l } = tickedBar();
    const there = reread(swapLogExercise(l, ex(l).id, assisted.pick, T(5)));
    expect(observe(there)).toMatchObject({ kg: 60, total: 0, best: 0 });
  });
  it('corrected to 30 there, the 30 is help: it never comes back as 30 kg lifted on the barbell', () => {
    const { l, id } = tickedBar();
    const there = reread(updateActual(reread(swapLogExercise(l, ex(l).id, assisted.pick, T(5))), id, { actualWeightKg: 30 }));
    expect(ex(there).swappedFrom?.done?.[0]).toMatchObject({ assisted: true, exerciseId: bar.pick.id });
    for (const back of [undoSwapLogExercise(there, ex(there).id, T(9)), swapLogExercise(there, ex(there).id, { ...bar.pick }, T(9))]) {
      expect(observe(reread(back))).toMatchObject({ kg: null, total: 0, best: 0 });
    }
  });
  it('a set ticked on the original counts for it again after Undo and after the picker (the coach Undo makes every same-kind set count)', () => {
    const { l } = tickedBar();
    const row = EXS[1]!;
    const there = reread(swapLogExercise(l, ex(l).id, row.pick, T(5)));
    expect(observe(reread(undoSwapLogExercise(there, ex(there).id, T(9))))).toMatchObject({ kg: 60, total: 300, best: 60 });
    expect(observe(reread(swapLogExercise(there, ex(there).id, { ...bar.pick }, T(9))))).toMatchObject({ kg: 60, total: 300, best: 60 });
  });
});

/**
 * Each case walks thousands of swaps: about 1.5 s alone, and over the default 5 s when the whole check shares a busy
 * machine (6.2 s measured on 25 Dec 2026). On GitHub's machines one case took 11 to 41 s inside the whole check, so
 * 30 s was too tight. It is pure computing, so a longer limit hides nothing.
 */
const WALK_LIMIT_MS = 120_000;

describe('the walk: a number never counts for a kind it was not entered on', () => {
  const all = paths();
  it('covers 156 paths', () => expect(all.length).toBe(156));

  // Why package.json leaves this file out of the second run (New Zealand time): nothing here can see the time zone. If this
  // fails, some code of the walk reads the local date or time: take the --exclude out of the test script again.
  describe('the time zone', () => {
    afterEach(() => vi.restoreAllMocks());
    it('is never looked at', () => {
      const refuse = (what: string) => () => {
        throw new Error(`the walk used ${what}`);
      };
      const local = Object.getOwnPropertyNames(Date.prototype).filter((k) => /^(get|set|to)/.test(k) && !/UTC|^getTime$|^setTime$|^toISOString$|^toJSON$/.test(k));
      expect(local).toEqual(expect.arrayContaining(['getDate', 'getDay', 'getHours', 'getTimezoneOffset', 'setHours', 'toLocaleDateString', 'toString']));
      for (const k of local) vi.spyOn(Date.prototype, k as 'getDate').mockImplementation(refuse(k));
      vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(refuse('Intl.DateTimeFormat'));
      const parse = Date.parse;
      // Only times with their zone written in them (Z or +05:30) mean the same everywhere.
      vi.spyOn(Date, 'parse').mockImplementation((t) => (/(Z|[+-]\d\d:\d\d)$/.test(t) ? parse(t) : refuse(`Date.parse('${t}')`)()));
      readBefore.clear();
      for (const p of all.filter((x) => x.length === 3)) for (const sc of scenarios(2)) for (const back of ['picker', 'undo'] as const) walk(p, sc, NUMBERS[0]![1], back);
      expect(Date.parse).toHaveBeenCalled();
    }, WALK_LIMIT_MS);
  });

  for (const [setName, nums] of NUMBERS) {
    for (const back of ['picker', 'undo'] as const) {
      it(`${setName}, back by ${back}`, () => {
        const failures: string[] = [];
        let n = 0;
        for (const p of all) {
          for (const sc of scenarios(p.length - 1)) {
            n++;
            for (const f of walk(p, sc, nums, back)) failures.push(`${p.map((e) => e.pick.name).join(' > ')} | ${JSON.stringify(sc)} | ${f}`);
          }
        }
        if (failures.length > 0) console.log(`WALK ${setName}/${back}: ${n} scenarios, ${failures.length} differences\n${failures.slice(0, 14).join('\n')}`);
        expect(failures).toEqual([]);
      }, WALK_LIMIT_MS);
    }
  }
});
