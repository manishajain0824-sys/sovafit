import { WorkoutDoc, completeSet, completeSetWith, loggerSetValues, pickChoice, resolveSetValues, startLogFromWorkout, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import type { LastResults } from './log-api';
import { buildSections, prefillSets } from './log-flow-model';
import {
  amountParts,
  applyLockTicks,
  compactName,
  currentLockStep,
  lockCardPlan,
  lockFinishLink,
  lockLink,
  lockPlace,
  parseLockCardPref,
  parseLockTicks,
  type LockTick,
} from './lock-card-model';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const NOW = '2026-11-24T10:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const LB = 0.45359237;

const set = (setType = 'normal', over: Record<string, unknown> = {}) => ({
  id: uuid(),
  setType,
  targetRepsMin: 10,
  targetRepsMax: 10,
  targetWeightKg: 45 * LB,
  targetDurationS: null,
  targetDistanceM: null,
  toFailure: false,
  restSeconds: 90,
  note: null,
  ...over,
});
const exercise = (name: string, sets: unknown[], trackingType = 'weight_reps') => ({
  id: uuid(),
  exerciseId: uuid(),
  exerciseName: name,
  trackingType,
  note: null,
  sets,
});
const block = (kind: string, exercises: unknown[]) => ({ id: uuid(), sectionId: null, kind, exercises });

function logOf(blocks: unknown[], name = 'Upper body A'): WorkoutLogDoc {
  const w = WorkoutDoc.parse({ id: uuid(), name, notes: null, sections: [], blocks });
  return startLogFromWorkout(w, uuid, NOW);
}

/** Upper body A: RDL 4 × 45 lb × 10, then a superset A (bench 3 × 40 lb × 12, row 3 × 70 lb × 12). */
function upperA(): WorkoutLogDoc {
  return logOf([
    block('straight', [exercise('Dumbbell Romanian Deadlift', [set(), set(), set(), set()])]),
    block('superset', [
      exercise('Dumbbell Bench Press', [1, 2, 3].map(() => set('normal', { targetRepsMin: 12, targetRepsMax: 12, targetWeightKg: 40 * LB }))),
      exercise('Seated Cable Row', [1, 2, 3].map(() => set('normal', { targetRepsMin: 12, targetRepsMax: 12, targetWeightKg: 70 * LB }))),
    ]),
  ]);
}

const setIds = (log: WorkoutLogDoc, bi: number, ei = 0) => log.blocks[bi].exercises[ei].sets.map((s) => s.id);
const tick = (log: WorkoutLogDoc, setId: string, at = NOW) => completeSetWith(log, setId, { reps: 10, weightKg: 45 * LB, durationS: null, distanceM: null }, at);

describe('lockCardPlan: a straight exercise', () => {
  it('shows the board A card: Exercise 1 of 2, Set 1 of 4, 45 lb × 10, ✓ Done, Next: Set 2', () => {
    const log = upperA();
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    const s = plan.steps[0];
    expect(s).toMatchObject({
      setId: setIds(log, 0)[0],
      action: 'tick',
      actionLabel: 'Done',
      workout: 'Upper body A',
      header: 'Exercise 1 of 2',
      tag: null,
      exercise: 'Dumbbell Romanian Deadlift',
      setLine: 'Set 1 of 4',
      amount: ['45 lb', '×', '10'],
      segments: ['current', 'todo', 'todo', 'todo'],
      next: { prefix: 'Next:', tag: null, text: 'Set 2 · 45 lb × 10' },
      compactLeading: 'RDL · 1/4',
      compactTrailing: '45 × 10',
      url: lockLink(log.id, setIds(log, 0)[0]),
    });
    expect(plan.steps[1]).toMatchObject({ setLine: 'Set 2 of 4', segments: ['done', 'current', 'todo', 'todo'], compactLeading: 'RDL · 2/4' });
  });

  it('follows sets ticked in the app (two-way): the card starts at the set after the newest tick', () => {
    const fresh = upperA();
    const ticked = tick(fresh, setIds(fresh, 0)[0]);
    const plan = lockCardPlan(ticked, 'lb', {}, undefined, NOW_MS)!;
    expect(plan.steps[0]).toMatchObject({ setId: setIds(fresh, 0)[1], setLine: 'Set 2 of 4' });
  });

  it('lists every set to the end, then the all-done card with Finish', () => {
    const log = upperA();
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    expect(plan.steps).toHaveLength(4 + 6);
    // Swift keeps the newest plan: it carries the log's revision.
    expect(plan.revision).toBe(log.revision);
    expect(plan.steps.at(-1)!.next).toEqual({ prefix: '', tag: null, text: 'Last set of the workout' });
    expect(plan.done).toEqual({
      title: 'All sets done',
      line: 'Upper body A · 3 of 3 exercises',
      actionLabel: 'Finish',
      url: lockFinishLink(log.id),
      compactTrailing: 'Done',
    });
  });

  it('says Next: with the next exercise when the exercise ends', () => {
    const log = upperA();
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    expect(plan.steps[3].next).toEqual({ prefix: 'Next:', tag: '1', text: 'Dumbbell Bench Press · 40 lb × 12' });
  });

  it('has no card for a finished workout or one with no sets', () => {
    expect(lockCardPlan({ ...upperA(), status: 'completed' }, 'lb', {}, undefined, NOW_MS)).toBeNull();
    expect(lockCardPlan({ ...upperA(), blocks: [] }, 'lb', {}, undefined, NOW_MS)).toBeNull();
  });

  it('never mentions rest: no rest timer on the card (PO rule)', () => {
    const plan = lockCardPlan(upperA(), 'lb', {}, undefined, NOW_MS)!;
    expect(JSON.stringify(plan)).not.toMatch(/rest|timer|countdown/i);
  });
});

describe('lockCardPlan: supersets go round by round', () => {
  it('1, 2, then round 2 from 1, with the number chip (no letter) and "Then 2 …"', () => {
    const log = upperA();
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    const ss = plan.steps.slice(4);
    expect(ss.map((s) => `${s.tag} ${s.header}`)).toEqual([
      '1 Superset A · Round 1 of 3',
      '2 Superset A · Round 1 of 3',
      '1 Superset A · Round 2 of 3',
      '2 Superset A · Round 2 of 3',
      '1 Superset A · Round 3 of 3',
      '2 Superset A · Round 3 of 3',
    ]);
    expect(ss[2]).toMatchObject({
      exercise: 'Dumbbell Bench Press',
      setLine: null,
      amount: ['40 lb', '×', '12'],
      segments: ['done', 'current', 'todo'],
      next: { prefix: 'Then', tag: '2', text: 'Seated Cable Row · 70 lb × 12' },
      compactLeading: 'Bench Press · 2/3',
    });
  });

  it('sets ticked out of order in the app: the card goes where the app goes (MJ, 24 Dec 2026)', () => {
    let log = logOf([block('superset', [exercise('Bench', [set(), set()]), exercise('Curl', [set(), set()])])]);
    const [bench] = log.blocks[0].exercises;
    log = completeSet(log, bench.sets[0].id, '2026-12-24T10:00:00.000Z');
    log = completeSet(log, bench.sets[1].id, '2026-12-24T10:01:00.000Z');
    const plan = lockCardPlan(log, 'lb', {}, undefined, Date.parse('2026-12-24T10:02:00.000Z'))!;
    expect(plan.steps.map((s) => `${s.tag} ${s.header}`)).toEqual(['2 Superset A · Round 1 of 2', '2 Superset A · Round 2 of 2']);
  });

  it('an uneven superset leaves the shorter exercise out of later rounds', () => {
    const log = logOf([
      block('superset', [exercise('Bench', [set(), set(), set()]), exercise('Curl', [set(), set()])]),
    ]);
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    expect(plan.steps.map((s) => s.tag)).toEqual(['1', '2', '1', '2', '1']);
  });
});

describe('lockCardPlan: pick-one, drops, warm-ups', () => {
  it('a pick-one group with nothing picked says "Choose in app" and the cards stop there', () => {
    const log = logOf([
      block('straight', [exercise('Squat', [set()])]),
      block('choice', [exercise('Bike sprints', [set()]), exercise('Sled push', [set()])]),
    ]);
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    expect(plan.steps).toHaveLength(2);
    expect(plan.steps[0].next).toEqual({ prefix: 'Next:', tag: null, text: 'Pick one · Bike sprints or Sled push' });
    expect(plan.steps[1]).toMatchObject({ action: 'choose', actionLabel: 'Choose in app', setId: null, values: null, exercise: 'Bike sprints or Sled push', next: null });
    expect(plan.steps[1].url).toBe(lockLink(log.id, setIds(log, 1)[0]));
  });

  it('a picked option logs like a straight exercise', () => {
    const log0 = logOf([block('choice', [exercise('Bike sprints', [set(), set()]), exercise('Sled push', [set(), set()])])]);
    const log = pickChoice(log0, log0.blocks[0].id, log0.blocks[0].exercises[1].id, NOW);
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    expect(plan.steps.map((s) => `${s.exercise} ${s.setLine} ${s.action}`)).toEqual(['Sled push Set 1 of 2 tick', 'Sled push Set 2 of 2 tick']);
    expect(plan.steps[0].header).toBe('Pick one · 1 of 1');
  });

  it('✓ on the main set, then the drop with its own weight', () => {
    const log = logOf([block('straight', [exercise('Cable Pushdown', [set('warmup', { targetWeightKg: 20 * LB }), set(), set('drop', { targetWeightKg: 30 * LB })])])]);
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    expect(plan.steps.map((s) => [s.setLine, s.amount.join(' ')])).toEqual([
      ['Warm-up 1 of 1', '20 lb × 10'],
      ['Set 1 of 1', '45 lb × 10'],
      ['Drop 1 of 1', '30 lb × 10'],
    ]);
    expect(plan.steps[1].next!.text).toBe('Drop 1 · 30 lb × 10');
    // The bar counts the set with its drop as one.
    expect(plan.steps[2].segments).toEqual(['done', 'current']);
  });
});

describe('lockCardPlan: other tracking types and units', () => {
  const one = (ex: unknown) => lockCardPlan(logOf([block('straight', [ex])]), 'lb', {}, undefined, NOW_MS)!.steps[0];

  it('bodyweight reps read "Bodyweight × 12"', () => {
    expect(one(exercise('Push Up', [set('normal', { targetWeightKg: null, targetRepsMin: 12, targetRepsMax: 12 })], 'reps'))).toMatchObject({
      amount: ['Bodyweight', '×', '12'],
      compactTrailing: '12 reps',
    });
    expect(one(exercise('Pull Up', [set('normal', { targetWeightKg: null, targetRepsMin: 8, targetRepsMax: 8 })]))).toMatchObject({ amount: ['Bodyweight', '×', '8'] });
  });

  it('timed and distance sets read "45 s" and "1 mi"', () => {
    expect(one(exercise('Plank', [set('normal', { targetWeightKg: null, targetRepsMin: null, targetRepsMax: null, targetDurationS: 45 })], 'time'))).toMatchObject({
      amount: ['45 s'],
      compactTrailing: '45 s',
      action: 'tick',
    });
    expect(one(exercise('Run', [set('normal', { targetWeightKg: null, targetRepsMin: null, targetRepsMax: null, targetDistanceM: 1609.344 })], 'distance'))).toMatchObject({ amount: ['1 mi'] });
  });

  it('a set to failure with no reps to pre-fill says "to failure" and still ticks, like the app', () => {
    const s = one(exercise('Curl', [set('normal', { toFailure: true, targetRepsMin: null, targetRepsMax: null })]));
    expect(s).toMatchObject({ amount: ['45 lb', '×', 'to failure'], action: 'tick', setLine: 'Set 1 of 1' });
  });

  it('a set with no numbers at all opens the app instead of ticking', () => {
    const s = one(exercise('Curl', [set('normal', { targetWeightKg: null, targetRepsMin: null, targetRepsMax: null })]));
    expect(s).toMatchObject({ action: 'open', actionLabel: 'Enter in app', values: null, amount: [] });
  });

  it('follows the kg setting', () => {
    const plan = lockCardPlan(upperA(), 'kg', {}, undefined, NOW_MS)!;
    // 45 lb is 20.41 kg, shown (and saved) on the kg plate step, as the logger does (#245).
    expect(plan.steps[0].amount).toEqual(['20.5 kg', '×', '10']);
    expect(plan.steps[0].compactTrailing).toBe('20.5 × 10');
  });

  it('weight and time together: "45 lb · 0:45"', () => {
    const ex = exercise('Farmers Carry', [set('normal', { targetRepsMin: null, targetRepsMax: null, targetDurationS: 45 })], 'weight_time');
    const log = logOf([block('straight', [ex])]);
    const e = log.blocks[0].exercises[0];
    expect(amountParts(e, e.sets[0], { reps: null, weightKg: 45 * LB, durationS: 75, distanceM: null }, 'lb')).toEqual(['45 lb', '·', '1:15']);
  });
});

describe('the ✓ saves what the app pre-fills', () => {
  it('uses last time when the coach set no weight, exactly as the logging screen', () => {
    const log = logOf([block('straight', [exercise('Bench', [set('normal', { targetWeightKg: null })])])]);
    const ex = log.blocks[0].exercises[0];
    const last: LastResults = {
      [ex.exerciseId]: { finishedAt: NOW, sets: [{ setType: 'normal', actualReps: 9, actualWeightKg: 50 * LB, actualDurationS: null, actualDistanceM: null }] },
    };
    const plan = lockCardPlan(log, 'lb', last, undefined, NOW_MS)!;
    const inApp = resolveSetValues(ex, ex.sets[0].id, prefillSets(ex, last, undefined), 'lb');
    expect(plan.steps[0].values).toEqual(inApp);
    expect(plan.steps[0].amount).toEqual(['50 lb', '×', '10']);
  });

  it('applyLockTicks does what the in-app ✓ does (completeSetWith with those values)', () => {
    const log = upperA();
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    const s = plan.steps[0];
    const t: LockTick = { id: 't1', logId: log.id, setId: s.setId!, values: s.values!, at: '2026-11-24T10:05:00.000Z' };
    const r = applyLockTicks(log, [t]);
    expect(r.log).toEqual(completeSetWith(log, s.setId!, s.values!, t.at));
    expect(r).toMatchObject({ handled: ['t1'], applied: 1 });
  });

  it('skips a set already ticked in the app, and clears ticks of another workout without applying them', () => {
    const log = upperA();
    const id0 = setIds(log, 0)[0];
    const ticked = tick(log, id0, '2026-11-24T10:01:00.000Z');
    const values = { reps: 99, weightKg: 1, durationS: null, distanceM: null };
    const r = applyLockTicks(ticked, [
      { id: 'a', logId: log.id, setId: id0, values, at: '2026-11-24T10:02:00.000Z' },
      { id: 'b', logId: 'other', setId: setIds(log, 0)[1], values, at: '2026-11-24T10:03:00.000Z' },
    ]);
    expect(r.log).toBe(ticked);
    expect(r).toMatchObject({ handled: ['a', 'b'], applied: 0 });
  });

  it('applies several ticks oldest first, so the superset cursor ends where the lock screen left it', () => {
    const log = upperA();
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    const ticks = plan.steps.slice(0, 5).map((s, i): LockTick => ({ id: `t${i}`, logId: log.id, setId: s.setId!, values: s.values!, at: new Date(NOW_MS + 60_000 * (5 - i)).toISOString() }));
    // Given newest first: still applied in time order.
    const r = applyLockTicks(log, [...ticks].reverse().map((t, i) => ({ ...t, at: new Date(NOW_MS + 60_000 * (i + 1)).toISOString() })));
    expect(r.applied).toBe(5);
    const again = lockCardPlan(r.log, 'lb', {}, undefined, NOW_MS + 600_000)!;
    expect(again.steps[0]).toMatchObject({ tag: '2', header: 'Superset A · Round 1 of 3' });
  });
});

describe('currentLockStep (what Swift shows)', () => {
  it('is the first step without a queued ✓, or null when all are queued', () => {
    const log = upperA();
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    const q = (k: number): LockTick[] => plan.steps.slice(0, k).map((s, i) => ({ id: String(i), logId: log.id, setId: s.setId!, values: s.values!, at: NOW }));
    expect(currentLockStep(plan, [])).toBe(plan.steps[0]);
    expect(currentLockStep(plan, q(2))).toBe(plan.steps[2]);
    expect(currentLockStep(plan, q(plan.steps.length))).toBeNull();
  });
});

describe('lockPlace', () => {
  it('stays on the page of the newest tick, then wraps round to a page skipped earlier', () => {
    const log = logOf([block('straight', [exercise('A', [set()])]), block('straight', [exercise('B', [set(), set()])])]);
    const skipped = tick(log, setIds(log, 1)[0]);
    const plan = lockCardPlan(skipped, 'lb', {}, undefined, NOW_MS)!;
    expect(plan.steps.map((s) => s.exercise)).toEqual(['B', 'A']);
    expect(lockPlace(skipped, buildSections(skipped))).toEqual({ section: 0, page: 1 });
  });
});

describe('parseLockTicks', () => {
  it('keeps well-formed ticks and drops anything else', () => {
    const good = { id: '1', logId: 'l', setId: 's', at: NOW, values: { reps: 10, weightKg: 20.4, durationS: null, distanceM: null } };
    expect(parseLockTicks(JSON.stringify([good, { id: 2 }, null, 'x', { ...good, at: 'nope' }, { ...good, id: '3', values: { reps: '10', extra: 1 } }]))).toEqual([
      good,
      { ...good, id: '3', values: { reps: null, weightKg: null, durationS: null, distanceM: null } },
    ]);
    expect(parseLockTicks('not json')).toEqual([]);
    expect(parseLockTicks('{}')).toEqual([]);
    expect(parseLockTicks(null)).toEqual([]);
  });
});

describe('compactName', () => {
  it('shortens for the Dynamic Island', () => {
    expect(compactName('Dumbbell Romanian Deadlift')).toBe('RDL');
    expect(compactName('Dumbbell Bench Press')).toBe('Bench Press');
    expect(compactName('Seated Cable Row')).toBe('Row');
    expect(compactName('Squat')).toBe('Squat');
    expect(compactName('Cable')).toBe('Cable');
  });
});

describe('parseLockCardPref', () => {
  it('is on unless switched off', () => {
    expect(parseLockCardPref(null)).toBe(true);
    expect(parseLockCardPref('on')).toBe(true);
    expect(parseLockCardPref('off')).toBe(false);
  });
});

describe('lock-screen ticks and auto-finish (review of #248)', () => {
  it('never moves lastActivityAt back when a queued tick is older than an in-app edit', () => {
    const log = upperA();
    const late = { ...log, lastActivityAt: '2026-11-24T11:00:00.000Z' };
    const s = lockCardPlan(late, 'lb', {}, undefined, NOW_MS)!.steps[0];
    const r = applyLockTicks(late, [{ id: 't', logId: log.id, setId: s.setId!, values: s.values!, at: '2026-11-24T10:30:00.000Z' }]);
    expect(r.log.lastActivityAt).toBe('2026-11-24T11:00:00.000Z');
  });

  it('a workout logged only from the lock screen for hours is not auto-finished once its ticks are applied first', async () => {
    const { foregroundCheck } = await import('./active-log-logic');
    const log = upperA(); // last in-app activity: 10:00
    const plan = lockCardPlan(log, 'lb', {}, undefined, NOW_MS)!;
    // Lock-screen ticks every few minutes from 12:00 to 13:30, app opened at 14:00 (4 h after the last in-app edit).
    const ticks: LockTick[] = plan.steps.slice(0, 4).map((s, i) => ({ id: `t${i}`, logId: log.id, setId: s.setId!, values: s.values!, at: new Date(NOW_MS + 2 * 3600_000 + i * 30 * 60_000).toISOString() }));
    const openedAt = NOW_MS + 4 * 3600_000;
    expect(foregroundCheck(log, openedAt)).not.toBeNull(); // without the ticks it would finish
    const withTicks = applyLockTicks(log, ticks).log;
    expect(foregroundCheck(withTicks, openedAt)).toBeNull();
    expect(withTicks.blocks[0].exercises[0].sets.every((x) => x.completedAt !== null)).toBe(true);
  });
});

describe('kg client on an lb plan (after #245)', () => {
  it('✓ saves the rounded weight the card (and the logger) shows, not the raw conversion', () => {
    const log = logOf([block('straight', [exercise('Bench', [set('normal', { targetWeightKg: 35 * LB })])])]); // 15.876 kg
    const ex = log.blocks[0].exercises[0];
    const plan = lockCardPlan(log, 'kg', {}, undefined, NOW_MS)!;
    const inApp = resolveSetValues(ex, ex.sets[0].id, prefillSets(ex, {}, undefined), 'kg');
    expect(plan.steps[0].values).toEqual(inApp);
    expect(plan.steps[0].values!.weightKg).not.toBeCloseTo(35 * LB, 3);
    expect(plan.steps[0].amount[0]).toBe(`${inApp.weightKg} kg`);
  });
});

describe('lockCardPlan: added weight on a bodyweight exercise', () => {
  // Set 1 was done with 45 lb added; set 2's box carries it, so the card has to as well.
  const log = () => {
    const bare = () => set('normal', { targetWeightKg: null });
    const l = logOf([block('straight', [exercise('Bodyweight Squat', [bare(), bare(), bare()], 'reps')])]);
    return tick(l, setIds(l, 0)[0]!);
  };

  // The Android notification passes the logger's own pre-fill: its "Log set" must save what the box shows.
  it("with the logger's pre-fill, shows and ticks the added weight", () => {
    const plan = lockCardPlan(log(), 'lb', {}, undefined, NOW_MS, loggerSetValues)!;
    expect(plan.steps[0]!.amount).toEqual(['45 lb', '×', '10']);
    expect(plan.steps[0]!.values?.weightKg).toBeCloseTo(45 * LB, 1);
    expect(plan.steps[1]!.values?.weightKg).toBeCloseTo(45 * LB, 1);
  });

  it('by default (the iPhone card) is unchanged', () => {
    const plan = lockCardPlan(log(), 'lb', {}, undefined, NOW_MS)!;
    expect(plan.steps[0]!.amount).toEqual(['Bodyweight', '×', '10']);
    expect(plan.steps[0]!.values?.weightKg).toBeNull();
  });
});
