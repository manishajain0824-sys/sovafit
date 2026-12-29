import { describe, expect, it } from 'vitest';
import type { ResultSet } from '../../src/logs/format';
import { EMPTY_VALUES, lastTimeFor, prefillWeightKg, resolveSetValues, resolveWeightKg, valuesToPatch } from '../../src/logs/prefill';
import { displayWeight, toKg } from '../../src/units/units';
import type { LogExerciseDoc, LogSetDoc, LogSetTarget } from '../../src/logs/schema';

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

type Target = Partial<LogSetTarget>;
type Actual = Partial<Pick<LogSetDoc, 'actualReps' | 'actualWeightKg' | 'actualDurationS' | 'actualDistanceM'>>;

const logSet = (setType: LogSetDoc['setType'], target: Target = {}, actual: Actual = {}, completed = false): LogSetDoc => ({
  id: id(),
  setType,
  target: {
    repsMin: null,
    repsMax: null,
    weightKg: null,
    durationS: null,
    distanceM: null,
    toFailure: false,
    restSeconds: null,
    ...target,
  },
  actualReps: null,
  actualWeightKg: null,
  actualDurationS: null,
  actualDistanceM: null,
  completedAt: completed ? '2026-11-06T10:00:00.000Z' : null,
  ...actual,
});

const ex = (sets: LogSetDoc[], trackingType: LogExerciseDoc['trackingType'] = 'weight_reps') => ({ sets, trackingType });

const prev = (setType: ResultSet['setType'], w: number | null, r: number | null = null): ResultSet => ({
  setType,
  actualReps: r,
  actualWeightKg: w,
  actualDurationS: null,
  actualDistanceM: null,
});

const plan = { repsMin: 8, repsMax: 10, weightKg: 60 };

describe('resolveSetValues', () => {
  it("uses the coach's numbers", () => {
    const e = ex([logSet('normal', plan)]);
    expect(resolveSetValues(e, e.sets[0]!.id, [])).toEqual({ reps: 10, weightKg: 60, durationS: null, distanceM: null });
  });

  it('carries a changed weight forward', () => {
    const e = ex([logSet('normal', plan, { actualWeightKg: 62.5 }), logSet('normal', plan)]);
    const v = resolveSetValues(e, e.sets[1]!.id, []);
    expect(v.weightKg).toBe(62.5);
    expect(v.reps).toBe(10);
  });

  it("keeps the coach's pyramid", () => {
    const e = ex([logSet('normal', plan, { actualWeightKg: 62.5 }), logSet('normal', { ...plan, weightKg: 70 })]);
    expect(resolveSetValues(e, e.sets[1]!.id, []).weightKg).toBe(70);
  });

  it('blank coach weight carries the earlier set', () => {
    const e = ex([logSet('normal', {}, { actualWeightKg: 40 }), logSet('normal')]);
    expect(resolveSetValues(e, e.sets[1]!.id, []).weightKg).toBe(40);
  });

  it('blank coach weight uses last time', () => {
    const e = ex([logSet('normal'), logSet('normal'), logSet('normal')]);
    const last = [prev('normal', 42), prev('normal', 44)];
    expect(e.sets.map((s) => resolveSetValues(e, s.id, last).weightKg)).toEqual([42, 44, 44]);
  });

  it("warm-ups don't carry into working sets", () => {
    const e = ex([logSet('warmup', {}, { actualWeightKg: 20 }), logSet('normal')]);
    expect(resolveSetValues(e, e.sets[1]!.id, []).weightKg).toBeNull();
    const last = [prev('warmup', 20)];
    expect(resolveSetValues(e, e.sets[0]!.id, last).weightKg).toBe(20);
    expect(resolveSetValues(e, e.sets[1]!.id, last).weightKg).toBeNull();
  });

  it('skipped earlier set', () => {
    const e = ex([
      logSet('normal', plan, { actualWeightKg: 62.5 }),
      logSet('normal', plan),
      logSet('normal', plan),
    ]);
    expect(resolveSetValues(e, e.sets[2]!.id, []).weightKg).toBe(62.5);
  });

  it('typed value wins', () => {
    const e = ex([logSet('normal', plan, { actualWeightKg: 62.5 }), logSet('normal', plan, { actualWeightKg: 55 })]);
    expect(resolveSetValues(e, e.sets[1]!.id, []).weightKg).toBe(55);
  });

  it("drop uses coach's drop weight", () => {
    const e = ex([logSet('normal', plan), logSet('drop', { ...plan, weightKg: 40 })]);
    expect(resolveSetValues(e, e.sets[1]!.id, []).weightKg).toBe(40);
  });

  it('client-added drop starts at the step above', () => {
    const e = ex([logSet('normal', {}, { actualWeightKg: 60 }), logSet('drop', {}, { actualWeightKg: 50 }), logSet('drop')]);
    expect(resolveSetValues(e, e.sets[1]!.id, []).weightKg).toBe(50);
    expect(resolveSetValues(e, e.sets[2]!.id, []).weightKg).toBe(50);
    const f = ex([logSet('normal', {}, { actualWeightKg: 60 }), logSet('drop')]);
    expect(resolveSetValues(f, f.sets[1]!.id, []).weightKg).toBe(60);
  });

  it('reps carry for an unplanned exercise', () => {
    const e = ex([logSet('normal', {}, { actualReps: 12 }), logSet('normal')]);
    expect(resolveSetValues(e, e.sets[1]!.id, []).reps).toBe(12);
  });

  it('untracked fields are null', () => {
    const e = ex([logSet('normal', plan)], 'reps');
    expect(resolveSetValues(e, e.sets[0]!.id, [prev('normal', 50, 5)])).toEqual({
      reps: 10,
      weightKg: null,
      durationS: null,
      distanceM: null,
    });
  });

  it('time exercise', () => {
    const e = ex([logSet('normal', { durationS: 45 })], 'time');
    expect(resolveSetValues(e, e.sets[0]!.id, [])).toEqual({ reps: null, weightKg: null, durationS: 45, distanceM: null });
  });

  it('unknown set id gives empty values', () => {
    expect(resolveSetValues(ex([logSet('normal', plan)]), 'nope', [])).toEqual(EMPTY_VALUES);
  });
});

describe('resolveSetValues edge cases', () => {
  it('an actual of 0 carries forward', () => {
    const e = ex([logSet('normal', plan, { actualWeightKg: 0 }), logSet('normal', plan)]);
    expect(resolveSetValues(e, e.sets[1]!.id, []).weightKg).toBe(0);
  });

  it('carries decimals', () => {
    const e = ex([logSet('normal', {}, { actualWeightKg: 62.5, actualReps: 8 }), logSet('normal')]);
    expect(resolveSetValues(e, e.sets[1]!.id, [])).toMatchObject({ weightKg: 62.5, reps: 8 });
  });

  it('a drop with no weight does not inherit from a warm-up above', () => {
    const e = ex([logSet('warmup', {}, { actualWeightKg: 20 }), logSet('drop')]);
    expect(resolveSetValues(e, e.sets[1]!.id, []).weightKg).toBeNull();
  });

  it('a drop with no coach weight and nothing above falls through to last time', () => {
    const e = ex([logSet('drop')]);
    expect(resolveSetValues(e, e.sets[0]!.id, [prev('drop', 30)]).weightKg).toBe(30);
  });

  it('reps carry while weight follows the coach', () => {
    const e = ex([
      logSet('normal', plan, { actualReps: 7, actualWeightKg: 60 }),
      logSet('normal', { ...plan, weightKg: 70, repsMin: null, repsMax: null }),
    ]);
    expect(resolveSetValues(e, e.sets[1]!.id, [])).toMatchObject({ reps: 7, weightKg: 70 });
  });

  it('a warm-up that is not first carries from the earlier warm-up', () => {
    const e = ex([logSet('normal', plan), logSet('warmup', {}, { actualWeightKg: 20 }), logSet('warmup')]);
    expect(resolveSetValues(e, e.sets[2]!.id, []).weightKg).toBe(20);
  });
});

describe('lastTimeFor', () => {
  it('matches the nth set of the same type, else the last of that type, else null', () => {
    const sets = [logSet('warmup'), logSet('normal'), logSet('normal'), logSet('normal')];
    const last = [prev('warmup', 20), prev('normal', 42), prev('normal', 44)];
    expect(lastTimeFor(sets, 0, last)?.actualWeightKg).toBe(20);
    expect(lastTimeFor(sets, 1, last)?.actualWeightKg).toBe(42);
    expect(lastTimeFor(sets, 3, last)?.actualWeightKg).toBe(44);
    expect(lastTimeFor(sets, 1, [])).toBeNull();
    expect(lastTimeFor([logSet('drop')], 0, last)).toBeNull();
  });

  it('uses the right drop index', () => {
    const sets = [logSet('normal'), logSet('drop'), logSet('drop')];
    const last = [prev('normal', 60), prev('drop', 50), prev('drop', 40)];
    expect(lastTimeFor(sets, 1, last)?.actualWeightKg).toBe(50);
    expect(lastTimeFor(sets, 2, last)?.actualWeightKg).toBe(40);
  });
});

describe('valuesToPatch', () => {
  it('maps names one to one', () => {
    expect(valuesToPatch({ reps: 1, weightKg: 2, durationS: 3, distanceM: 4 })).toEqual({
      actualReps: 1,
      actualWeightKg: 2,
      actualDurationS: 3,
      actualDistanceM: 4,
    });
  });
});

describe('resolveSetValues with the client\'s units: the pre-fill is the rounded weight they load', () => {
  const lb35 = toKg(35, 'lb');

  it('an lb plan viewed in kg pre-fills 16 kg (from 35 lb); the plan itself is unchanged', () => {
    const e = ex([logSet('normal', { ...plan, weightKg: lb35 })]);
    expect(resolveSetValues(e, e.sets[0]!.id, [], 'kg').weightKg).toBe(16);
    expect(e.sets[0]!.target.weightKg).toBe(15.876);
  });

  it('an lb plan viewed in lb keeps the exact stored pounds (35 lb)', () => {
    const e = ex([logSet('normal', { ...plan, weightKg: lb35 })]);
    expect(resolveSetValues(e, e.sets[0]!.id, [], 'lb').weightKg).toBe(lb35);
  });

  it('a kg plan viewed in lb pre-fills whole pounds (20 kg -> 44 lb)', () => {
    const e = ex([logSet('normal', { ...plan, weightKg: 20 })]);
    expect(resolveSetValues(e, e.sets[0]!.id, [], 'lb').weightKg).toBe(toKg(44, 'lb'));
  });

  it('a kg plan viewed in kg is untouched (61.25 stays 61.25)', () => {
    const e = ex([logSet('normal', { ...plan, weightKg: 61.25 })]);
    expect(resolveSetValues(e, e.sets[0]!.id, [], 'kg').weightKg).toBe(61.25);
  });

  it('rounds last time too, but never what the client typed on this set', () => {
    const e = ex([logSet('normal', { repsMin: 8 }), logSet('normal', { repsMin: 8 }, { actualWeightKg: lb35 })]);
    expect(resolveSetValues(e, e.sets[0]!.id, [prev('normal', lb35, 8)], 'kg').weightKg).toBe(16);
    expect(resolveSetValues(e, e.sets[1]!.id, [], 'kg').weightKg).toBe(lb35);
  });

  it('without units (the coach site) nothing changes', () => {
    const e = ex([logSet('normal', { ...plan, weightKg: lb35 })]);
    expect(resolveSetValues(e, e.sets[0]!.id, []).weightKg).toBe(lb35);
  });

  it('does not drift: a logged 16 kg pre-fills 16 again and reads 16 kg, and 35 lb in lb view', () => {
    const next = ex([logSet('normal', { repsMin: 8 })]);
    expect(resolveSetValues(next, next.sets[0]!.id, [prev('normal', 16, 8)], 'kg').weightKg).toBe(16);
    expect(prefillWeightKg(16, 'kg')).toBe(16);
    expect(prefillWeightKg(prefillWeightKg(lb35, 'kg'), 'kg')).toBe(16);
    expect(displayWeight(16, 'kg')).toBe(16);
    expect(displayWeight(16, 'lb')).toBe(35);
    expect(prefillWeightKg(16, 'lb')).toBe(lb35);
  });

  it('an unrounded lb weight (45 lb = 20.41165665 kg) reads and pre-fills as 20.5 kg; 53.75 kg stays exact', () => {
    const lb45 = 45 * 0.45359237;
    expect(displayWeight(lb45, 'kg')).toBe(20.5);
    expect(prefillWeightKg(lb45, 'kg')).toBe(20.5);
    expect(displayWeight(toKg(45, 'lb'), 'kg')).toBe(20.5);
    expect(prefillWeightKg(53.75, 'kg')).toBe(53.75);
  });
});

describe("the client's last weight wins over an unchanged plan weight", () => {
  const then = (setType: ResultSet['setType'], lifted: number | null, planned: number | null, reps = 6): ResultSet => ({
    ...prev(setType, lifted, reps),
    targetWeightKg: planned,
  });
  const weight = (e: ReturnType<typeof ex>, i: number, last: ResultSet[]) => resolveSetValues(e, e.sets[i]!.id, last).weightKg;

  it('fills what was lifted last time, and leaves the reps to the plan', () => {
    const e = ex([logSet('normal', plan)]);
    expect(resolveSetValues(e, e.sets[0]!.id, [then('normal', 50, 60)])).toMatchObject({ weightKg: 50, reps: 10 });
  });

  it("fills the plan's new number when the plan changed since then", () => {
    const e = ex([logSet('normal', plan)]);
    expect(weight(e, 0, [then('normal', 50, 57.5)])).toBe(60);
    expect(weight(e, 0, [then('normal', 50, null)])).toBe(60);
  });

  it("keeps the plan's number with no plan weight on the last results (older server or copy)", () => {
    const e = ex([logSet('normal', plan)]);
    expect(weight(e, 0, [prev('normal', 50, 6)])).toBe(60);
  });

  it("keeps the plan's number when never done, or done without a weight", () => {
    const e = ex([logSet('normal', plan)]);
    expect(weight(e, 0, [])).toBe(60);
    expect(weight(e, 0, [then('normal', null, 60)])).toBe(60);
  });

  it('matches set by set, warm-ups and drops included', () => {
    const e = ex([
      logSet('warmup', { ...plan, weightKg: 30 }),
      logSet('normal', plan),
      logSet('normal', { ...plan, weightKg: 70 }),
      logSet('drop', { ...plan, weightKg: 40 }),
    ]);
    const last = [then('warmup', 35, 30), then('normal', 62.5, 60), then('normal', 65, 67.5), then('drop', 45, 40)];
    expect(e.sets.map((_, i) => weight(e, i, last))).toEqual([35, 62.5, 70, 45]);
  });

  it("still puts today's entry and carried change first", () => {
    const e = ex([logSet('normal', plan, { actualWeightKg: 55 }), logSet('normal', plan)]);
    const last = [then('normal', 50, 60), then('normal', 50, 60)];
    expect(weight(e, 0, last)).toBe(55);
    expect(weight(e, 1, last)).toBe(55);
  });

  it('gives the added weight of a bodyweight exercise the same rule, rounded as it shows', () => {
    const e = ex([logSet('normal', plan)]);
    expect(resolveWeightKg(e, e.sets[0]!.id, [then('normal', 50, 60)])).toBe(50);
    const lb = resolveSetValues(e, e.sets[0]!.id, [then('normal', 50.01, 60)], 'lb').weightKg;
    expect(lb).toBe(prefillWeightKg(50.01, 'lb'));
  });
});

describe('only a number the client changed carries to later sets', () => {
  const at = (w: number | null) => ({ repsMin: 8, repsMax: 10, weightKg: w });
  const then = (w: number, planned: number | null): ResultSet => ({ ...prev('normal', w, 10), targetWeightKg: planned });
  const weight = (e: ReturnType<typeof ex>, i: number, last: ResultSet[]) => resolveSetValues(e, e.sets[i]!.id, last).weightKg;
  const ticked = (w: number, target: number | null) => logSet('normal', at(target), { actualWeightKg: w }, true);
  const open = (target: number | null) => logSet('normal', at(target));

  it.each([[60], [null]])('leaves each later set its own last weight after an unchanged tick (plan %s)', (target) => {
    const last = [then(50, target), then(55, target), then(57.5, target)];
    const e = ex([ticked(50, target), ticked(55, target), open(target)]);
    expect(weight(ex([ticked(50, target), open(target)]), 1, last)).toBe(55);
    expect(weight(e, 2, last)).toBe(57.5);
  });

  it('carries a changed number on, also past later sets ticked unchanged', () => {
    const last = [then(50, 60), then(55, 60), then(57.5, 60)];
    expect(weight(ex([ticked(52.5, 60), open(60)]), 1, last)).toBe(52.5);
    expect(weight(ex([ticked(52.5, 60), ticked(52.5, 60), open(60)]), 2, last)).toBe(52.5);
    expect(weight(ex([ticked(52.5, 60), ticked(45, 60), open(60)]), 2, last)).toBe(45);
  });

  it('counts a rounded or saved pre-fill as unchanged', () => {
    const last = [then(27.2155422, null), then(30, null)];
    // Stored with three decimals.
    expect(weight(ex([ticked(27.216, null), open(null)]), 1, last)).toBe(30);
  });

  it('keeps a set with no last weight on what was just lifted', () => {
    const e = ex([ticked(50, null), open(null)]);
    expect(weight(e, 1, [then(50, null)])).toBe(50);
  });

  it('stops a change at a ticked set the coach planned differently', () => {
    const e = ex([ticked(40, 35), ticked(45, 45), open(35)]);
    expect(weight(e, 2, [])).toBe(35);
  });
});
