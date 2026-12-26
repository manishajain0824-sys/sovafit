import { describe, expect, it } from 'vitest';
import { strengthSeriesAll, zeroHelpAll } from '../../src/awards/strength-series';
import type { TrackingType } from '../../src/exercises/tracking';
import type { LogBlockDoc, LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { toKg } from '../../src/units/units';
import { SUMMARY_RULES, overallChange, progressRecap } from '../../src/progress/recap';
import { compareWithLastSession } from '../../src/workouts/session-compare';
import { uuid } from '../logs/fixture';

const TARGET = { repsMin: null, repsMax: null, weightKg: null, durationS: null, distanceM: null, inclinePct: null, level: null, toFailure: false, restSeconds: null };

/** lb / kg: the weight as typed, stored as the app stores it (toKg, 3 decimals). */
type SetSpec = { lb?: number; kg?: number; reps?: number; s?: number; m?: number; warmup?: boolean; open?: boolean };
type ExSpec = { id: string; name: string; type?: TrackingType; sets: SetSpec[] };

const set = (x: SetSpec): LogSetDoc => ({
  id: uuid(),
  setType: x.warmup ? 'warmup' : 'normal',
  target: TARGET,
  actualReps: x.reps ?? null,
  actualWeightKg: x.lb !== undefined ? toKg(x.lb, 'lb') : x.kg !== undefined ? toKg(x.kg, 'kg') : null,
  actualDurationS: x.s ?? null,
  actualDistanceM: x.m ?? null,
  actualInclinePct: null,
  actualLevel: null,
  completedAt: x.open ? null : '2026-12-01T10:00:00.000Z',
});

const ex = (x: ExSpec): LogExerciseDoc => ({
  id: uuid(),
  exerciseId: x.id,
  exerciseName: x.name,
  trackingType: x.type ?? 'weight_reps',
  plannedWorkoutExerciseId: null,
  swappedFromExerciseId: null,
  note: null,
  sets: x.sets.map(set),
  substituteId: null,
  substituteOptions: [],
});

const straight = (e: ExSpec): LogBlockDoc => ({ id: uuid(), sectionId: null, pickedExerciseId: null, kind: 'straight', exercises: [ex(e)] });

const log = (finishedAt: string, exercises: ExSpec[]): WorkoutLogDoc => ({
  id: uuid(),
  workoutId: 'wwwwwwww-0000-4000-8000-000000000001',
  name: 'Full Body Strong',
  status: 'completed',
  startedAt: finishedAt,
  finishedAt,
  lastActivityAt: finishedAt,
  autoFinished: false,
  revision: 1,
  notes: null,
  sections: [],
  blocks: exercises.map(straight),
});

const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
const BENCH = id(1);
const SQUAT = id(2);
const ROW = id(3);
const DEAD = id(4);
const PUSH = id(5);
const PLANK = id(6);
const RUN = id(7);
const BAND = id(8);
const SWAP = id(9);

const times = (n: number, s: SetSpec): SetSpec[] => Array.from({ length: n }, () => s);
const LAST = '2026-12-01T10:00:00.000Z';
const NOW = '2026-12-08T10:00:00.000Z';

// The mockup's Full Body Strong: 13,400 lb last time, 14,220 lb this time, 6 of 8 exercises up.
const lastSession = log(LAST, [
  { id: BENCH, name: 'Bench Press', sets: times(3, { lb: 185, reps: 8 }) }, // 4,440
  { id: SQUAT, name: 'Back Squat', sets: times(4, { lb: 225, reps: 5 }) }, // 4,500
  { id: ROW, name: 'Barbell Row', sets: times(3, { lb: 135, reps: 10 }) }, // 4,050
  { id: DEAD, name: 'Deadlift', sets: [{ lb: 205, reps: 2 }] }, // 410
  { id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 15 }, { reps: 12 }] },
  { id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 60 }] },
  { id: RUN, name: 'Treadmill Run', type: 'cardio', sets: [{ m: 2000, s: 720 }] },
  { id: BAND, name: 'Band Pull-Apart', type: 'reps', sets: [{ reps: 15 }] },
]);
const thisSession = log(NOW, [
  { id: BENCH, name: 'Bench Press', sets: [{ lb: 95, reps: 10, open: true }, ...times(3, { lb: 190, reps: 8 })] }, // 4,560
  { id: SQUAT, name: 'Back Squat', sets: times(4, { lb: 225, reps: 5 }) }, // 4,500
  { id: ROW, name: 'Barbell Row', sets: times(3, { lb: 135, reps: 11 }) }, // 4,455
  { id: DEAD, name: 'Deadlift', sets: [{ lb: 235, reps: 3 }] }, // 705
  { id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 18 }, { reps: 14 }] },
  { id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 60 }] },
  { id: RUN, name: 'Treadmill Run', type: 'cardio', sets: [{ m: 2500, s: 900 }] },
  { id: BAND, name: 'Band Pull-Apart', type: 'reps', sets: [{ reps: 20 }] },
]);

const byId = (c: ReturnType<typeof compareWithLastSession>, exerciseId: string) => c.exercises.find((e) => e.exerciseId === exerciseId)!;

describe('compareWithLastSession: the mockup numbers', () => {
  const lb = compareWithLastSession(thisSession, lastSession, { weight: 'lb', distance: 'mi' });

  it('totals 13,400 lb -> 14,220 lb = +6%', () => {
    expect(lb.total).toMatchObject({
      metric: 'load',
      thisTime: { value: '14,220', unit: 'lb', text: '14,220 lb' },
      lastTime: { value: '13,400', unit: 'lb', text: '13,400 lb' },
      percent: 6,
      percentText: '+6%',
      tone: 'up',
    });
  });

  it('counts 6 of 8 exercises improved', () => {
    expect(lb.improved).toEqual({ count: 6, total: 8, text: '6/8' });
    expect(lb.hasPrevious).toBe(true);
  });

  it('gives each exercise its status and text', () => {
    expect(lb.exercises.map((e) => [e.name, e.status, e.text])).toEqual([
      ['Bench Press', 'up', '+5 lb'],
      ['Back Squat', 'same', 'Same'],
      ['Barbell Row', 'up', '+1 rep'],
      ['Deadlift', 'up', '+30 lb'],
      ['Push-Up', 'up', '+3 reps'],
      ['Plank', 'same', 'Same'],
      ['Treadmill Run', 'up', '+0.31 mi'],
      ['Band Pull-Apart', 'up', '+5 reps'],
    ]);
  });

  it('reads the same session in kg and km (stored kg, converted for display)', () => {
    const kg = compareWithLastSession(thisSession, lastSession, { weight: 'kg', distance: 'km' });
    expect(kg.total?.thisTime.text).toBe('6,450 kg');
    expect(kg.total?.lastTime?.text).toBe('6,078 kg');
    expect(kg.total?.percentText).toBe('+6%');
    expect(kg.improved.text).toBe('6/8');
    // An lb-entered weight viewed in kg goes to 0.5 kg: 185 -> 84 kg, 190 -> 86 kg; 205 -> 93, 235 -> 106.5.
    expect(byId(kg, BENCH).text).toBe('+2 kg');
    expect(byId(kg, DEAD).text).toBe('+13.5 kg');
    expect(byId(kg, RUN).text).toBe('+500 m');
  });
});

describe('compareWithLastSession: first time and changes', () => {
  it('first time: no last value, every exercise First time, 0 improved', () => {
    const c = compareWithLastSession(thisSession, null, 'lb');
    expect(c.hasPrevious).toBe(false);
    expect(c.total).toMatchObject({ thisTime: { text: '14,220 lb' }, lastTime: null, previous: null, percent: null, percentText: null, tone: null });
    expect(c.exercises.every((e) => e.status === 'first' && e.text === 'First time' && e.previous === null)).toBe(true);
    expect(c.improved.text).toBe('0/8');
  });

  it('ignores a "previous" that is the same log', () => {
    expect(compareWithLastSession(thisSession, thisSession, 'lb').hasPrevious).toBe(false);
  });

  it('an added or swapped-in exercise is First time; one dropped since is not listed', () => {
    const prev = log(LAST, [
      { id: BENCH, name: 'Bench Press', sets: [{ lb: 185, reps: 8 }] },
      { id: SQUAT, name: 'Back Squat', sets: [{ lb: 225, reps: 5 }] },
    ]);
    const cur = log(NOW, [
      { id: BENCH, name: 'Bench Press', sets: [{ lb: 185, reps: 8 }] },
      { id: SWAP, name: 'Leg Press', sets: [{ lb: 400, reps: 10 }] },
    ]);
    const c = compareWithLastSession(cur, prev, 'lb');
    expect(c.exercises.map((e) => [e.name, e.text])).toEqual([
      ['Bench Press', 'Same'],
      ['Leg Press', 'First time'],
    ]);
    expect(c.improved.text).toBe('0/2');
    // 1,480 + 4,000 against 1,480 + 1,125.
    expect(c.total?.percentText).toBe('+110%');
  });

  it('measured another way last time (bodyweight then, weighted now) is First time', () => {
    const prev = log(LAST, [{ id: PUSH, name: 'Dips', sets: [{ reps: 10 }] }]);
    const cur = log(NOW, [{ id: PUSH, name: 'Dips', sets: [{ lb: 25, reps: 8 }] }]);
    expect(byId(compareWithLastSession(cur, prev, 'lb'), PUSH).text).toBe('First time');
  });

  it('zero completed sets: the exercise is left out of the count; none done at all gives no total', () => {
    const prev = log(LAST, [{ id: BENCH, name: 'Bench Press', sets: [{ lb: 185, reps: 8 }] }]);
    const cur = log(NOW, [
      { id: BENCH, name: 'Bench Press', sets: [{ lb: 195, reps: 8 }] },
      { id: SQUAT, name: 'Back Squat', sets: [{ lb: 225, reps: 5, open: true }] },
    ]);
    const c = compareWithLastSession(cur, prev, 'lb');
    expect(c.improved.text).toBe('1/1');
    const none = compareWithLastSession(log(NOW, [{ id: SQUAT, name: 'Back Squat', sets: [{ lb: 225, reps: 5, open: true }] }]), prev, 'lb');
    expect(none).toMatchObject({ total: null, exercises: [], improved: { count: 0, total: 0, text: '0/0' } });
  });

  it('ties: same totals read 0% (tone same) and same sets read Same', () => {
    const a = log(LAST, [{ id: BENCH, name: 'Bench Press', sets: times(3, { lb: 185, reps: 8 }) }]);
    const b = log(NOW, [{ id: BENCH, name: 'Bench Press', sets: times(3, { lb: 185, reps: 8 }) }]);
    const c = compareWithLastSession(b, a, 'lb');
    expect(c.total).toMatchObject({ percent: 0, percentText: '0%', tone: 'same' });
    expect(byId(c, BENCH)).toMatchObject({ status: 'same', text: 'Same' });
    expect(c.improved.text).toBe('0/1');
  });

  it('a lighter, stronger set is up; a lighter, weaker one is down; fewer reps is down', () => {
    const prev = log(LAST, [
      { id: BENCH, name: 'Bench Press', sets: [{ lb: 115, reps: 8 }] },
      { id: SQUAT, name: 'Back Squat', sets: [{ lb: 225, reps: 5 }] },
      { id: ROW, name: 'Barbell Row', sets: [{ lb: 135, reps: 10 }] },
    ]);
    const cur = log(NOW, [
      { id: BENCH, name: 'Bench Press', sets: [{ lb: 105, reps: 12 }] },
      { id: SQUAT, name: 'Back Squat', sets: [{ lb: 205, reps: 5 }] },
      { id: ROW, name: 'Barbell Row', sets: [{ lb: 135, reps: 8 }] },
    ]);
    const c = compareWithLastSession(cur, prev, 'lb');
    expect(byId(c, BENCH)).toMatchObject({ status: 'up', text: '−10 lb' });
    expect(byId(c, SQUAT)).toMatchObject({ status: 'down', text: '−20 lb' });
    expect(byId(c, ROW)).toMatchObject({ status: 'down', text: '−2 reps' });
    expect(c.improved.text).toBe('1/3');
  });
});

describe('compareWithLastSession: bodyweight, band, timed, cardio', () => {
  it('bodyweight only: Total reps, not load', () => {
    const prev = log(LAST, [{ id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 15 }, { reps: 12 }] }]);
    const cur = log(NOW, [{ id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 18 }, { reps: 14 }, { reps: 5, warmup: true }] }]);
    const c = compareWithLastSession(cur, prev, 'lb');
    expect(c.total).toMatchObject({ metric: 'reps', thisTime: { text: '32 reps' }, lastTime: { text: '27 reps' }, percentText: '+19%' });
    const first = compareWithLastSession(cur, null, 'lb');
    expect(first.total).toMatchObject({ metric: 'reps', lastTime: null, percentText: null });
  });

  it('a band logged with a "weight" is compared by reps only', () => {
    const prev = log(LAST, [{ id: BAND, name: 'Band Pull-Apart', sets: [{ lb: 30, reps: 15 }] }]);
    const cur = log(NOW, [{ id: BAND, name: 'Band Pull-Apart', sets: [{ lb: 50, reps: 15 }] }]);
    expect(byId(compareWithLastSession(cur, prev, 'lb'), BAND)).toMatchObject({ metric: 'reps', status: 'same', text: 'Same' });
  });

  it('assisted: equal reps and less help is up', () => {
    const prev = log(LAST, [{ id: BAND, name: 'Assisted Pull-Up', sets: [{ lb: 40, reps: 8 }] }]);
    const cur = log(NOW, [{ id: BAND, name: 'Assisted Pull-Up', sets: [{ lb: 30, reps: 8 }] }]);
    expect(byId(compareWithLastSession(cur, prev, 'lb'), BAND)).toMatchObject({ status: 'up', text: '−10 lb assist' });
  });

  it('timed holds compare the best seconds', () => {
    const prev = log(LAST, [{ id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 45 }, { s: 60 }] }]);
    const cur = log(NOW, [{ id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 75 }] }]);
    expect(byId(compareWithLastSession(cur, prev, 'lb'), PLANK)).toMatchObject({ metric: 'time', status: 'up', text: '+15 s', current: 75, previous: 60 });
  });

  it('cardio distance reads in the profile distance unit; a few metres in miles is Same', () => {
    const prev = log(LAST, [{ id: RUN, name: 'Run', type: 'cardio', sets: [{ m: 5000, s: 1800 }] }]);
    const far = log(NOW, [{ id: RUN, name: 'Run', type: 'cardio', sets: [{ m: 6609.344, s: 2100 }] }]);
    expect(byId(compareWithLastSession(far, prev, { weight: 'kg', distance: 'mi' }), RUN).text).toBe('+1 mi');
    expect(byId(compareWithLastSession(far, prev, { weight: 'lb', distance: 'km' }), RUN).text).toBe('+1.61 km');
    const short = log(NOW, [{ id: RUN, name: 'Run', type: 'cardio', sets: [{ m: 4996, s: 1800 }] }]);
    expect(byId(compareWithLastSession(short, prev, { weight: 'lb', distance: 'mi' }), RUN)).toMatchObject({ status: 'same', text: 'Same' });
    expect(byId(compareWithLastSession(short, prev, { weight: 'kg', distance: 'km' }), RUN)).toMatchObject({ status: 'down', text: '−4 m' });
  });
});

describe('compareWithLastSession: Heaviest yet', () => {
  const older = log('2026-11-24T10:00:00.000Z', [
    { id: BENCH, name: 'Bench Press', sets: [{ lb: 200, reps: 3 }] },
    { id: DEAD, name: 'Deadlift', sets: [{ lb: 225, reps: 1 }] },
  ]);
  const series = strengthSeriesAll([older, lastSession, thisSession], 'UTC');

  it('flags an all-time heaviest weight, not just heavier than last time', () => {
    const c = compareWithLastSession(thisSession, lastSession, 'lb', { strengthHistory: series, timeZone: 'UTC' });
    // Bench 190 beats last time (185) but not 200 three weeks ago; Deadlift 235 beats every earlier time.
    expect(c.exercises.filter((e) => e.heaviestYet).map((e) => e.name)).toEqual(['Deadlift']);
    expect(byId(c, BENCH)).toMatchObject({ status: 'up', heaviestYet: false });
  });

  it('never flags without the strength series, or for a first-ever exercise', () => {
    expect(compareWithLastSession(thisSession, lastSession, 'lb').exercises.some((e) => e.heaviestYet)).toBe(false);
    const only = strengthSeriesAll([thisSession], 'UTC');
    expect(compareWithLastSession(thisSession, null, 'lb', { strengthHistory: only, timeZone: 'UTC' }).exercises.some((e) => e.heaviestYet)).toBe(false);
  });
});

describe('compareWithLastSession: Least help yet (assisted, from the client’s earlier logs)', () => {
  const PULL = id(10);
  const pull = (at: string, ...lbs: Array<number | undefined>) => log(at, [{ id: PULL, name: 'Assisted Pull-Up', sets: lbs.map((lb) => ({ ...(lb === undefined ? {} : { lb }), reps: 8 })) }]);
  const yet = (now: WorkoutLogDoc, ...earlier: WorkoutLogDoc[]) => {
    const history = strengthSeriesAll([...earlier, now], 'UTC');
    return byId(compareWithLastSession(now, earlier[earlier.length - 1] ?? null, 'lb', { strengthHistory: history, zeroHelp: zeroHelpAll([...earlier, now]), timeZone: 'UTC' }), PULL).heaviestYet;
  };
  const first = pull('2026-11-24T10:00:00.000Z', 40, 50);
  const second = pull(LAST, 50, 60);

  it('less help than every earlier workout, not only than last time', () => {
    expect(yet(pull(NOW, 30, 50), first, second)).toBe(true);
    expect(yet(pull(NOW, 45), first, second)).toBe(false); // less than last time's 50, not than 40 before it
    expect(yet(pull(NOW, 40), first, second)).toBe(false); // equal
    expect(yet(pull(NOW, 80), first, second)).toBe(false); // more help is never a best
  });

  it('claims nothing at the first-ever session, without a weight, or without the earlier logs', () => {
    expect(yet(pull(NOW, 30))).toBe(false);
    expect(yet(pull(NOW, undefined), first)).toBe(false);
    expect(byId(compareWithLastSession(pull(NOW, 30), first, 'lb'), PULL).heaviestYet).toBe(false);
  });

  it('0 help is the least there is: the first time gets the tag, nothing after it does', () => {
    const zero = pull('2026-11-24T10:00:00.000Z', 0, 40);
    expect(yet(pull(NOW, 0), first, second)).toBe(true);
    expect(yet(pull(NOW, 0, 50), first, second)).toBe(true);
    expect(yet(pull(NOW, 30), zero, second)).toBe(false); // 0 beside a set with help, an earlier workout
    expect(yet(pull(NOW, 0), zero, second)).toBe(false); // done before
    expect(yet(pull(NOW, 30), pull(LAST, 0))).toBe(false);
    expect(yet(pull(NOW, 0))).toBe(false); // first-ever session
  });

  it('an empty weight is not 0: it never counts and never claims', () => {
    expect(yet(pull(NOW, undefined), first, second)).toBe(false);
    expect(yet(pull(NOW, 30), pull('2026-11-24T10:00:00.000Z', undefined, 40), second)).toBe(true);
  });

  it('a 0 only on a warm-up, an open set or a set with no reps is no 0 help', () => {
    const odd = log('2026-11-24T10:00:00.000Z', [{ id: PULL, name: 'Assisted Pull-Up', sets: [{ lb: 0, reps: 8, warmup: true }, { lb: 0, reps: 8, open: true }, { lb: 0 }, { lb: 40, reps: 8 }] }]);
    expect(yet(pull(NOW, 30), odd, second)).toBe(true);
  });

  it('claims nothing when it isn’t known whether 0 help was done before (a copy saved by an older app)', () => {
    const now = pull(NOW, 30);
    expect(byId(compareWithLastSession(now, second, 'lb', { strengthHistory: strengthSeriesAll([first, second, now], 'UTC'), timeZone: 'UTC' }), PULL).heaviestYet).toBe(false);
  });

  it('a normal exercise is untouched by a 0: heaviest as before, with or without zeroHelp', () => {
    const squat = (at: string, ...lbs: number[]) => log(at, [{ id: SQUAT, name: 'Barbell Squat', sets: lbs.map((lb) => ({ lb, reps: 5 })) }]);
    const [a, b] = [squat(LAST, 0, 200), squat(NOW, 0, 210)];
    expect(zeroHelpAll([a, b])).toEqual({});
    for (const extra of [{}, { zeroHelp: zeroHelpAll([a, b]) }]) {
      expect(byId(compareWithLastSession(b, a, 'lb', { strengthHistory: strengthSeriesAll([a, b], 'UTC'), timeZone: 'UTC', ...extra }), SQUAT).heaviestYet).toBe(true);
    }
    const zeroOnly = squat(NOW, 0);
    expect(compareWithLastSession(zeroOnly, a, 'lb', { strengthHistory: strengthSeriesAll([a, zeroOnly], 'UTC'), timeZone: 'UTC' }).exercises.every((e) => !e.heaviestYet)).toBe(true);
  });

  it('a band’s number is no weight, so it never gets the tag', () => {
    const band = (at: string, lb: number) => log(at, [{ id: BAND, name: 'Band Pull-Apart', sets: [{ lb, reps: 15 }] }]);
    const [a, b] = [band(LAST, 30), band(NOW, 50)];
    expect(byId(compareWithLastSession(b, a, 'lb', { strengthHistory: strengthSeriesAll([a, b], 'UTC'), timeZone: 'UTC' }), BAND).heaviestYet).toBe(false);
  });
});

describe('whole-percent change (overallChange with SUMMARY_RULES)', () => {
  it('rounds to a whole percent and signs it', () => {
    const d = SUMMARY_RULES.percentDecimals;
    expect(overallChange(14220, 13400, d)).toEqual({ percent: 6, text: '+6%', tone: 'up' });
    expect(overallChange(13000, 13400, d)).toEqual({ percent: -3, text: '−3%', tone: 'down' });
    expect(overallChange(13401, 13400, d)).toEqual({ percent: 0, text: '0%', tone: 'same' });
    expect(overallChange(100, 0, d)).toBeNull();
    // The recap's default stays one decimal.
    expect(overallChange(14220, 13400)?.text).toBe('+6.1%');
  });
});

describe('compareWithLastSession agrees with the recap read with SUMMARY_RULES', () => {
  const prev = log(LAST, [
    { id: BENCH, name: 'Bench Press', sets: [{ lb: 45, reps: 8 }] },
    { id: BAND, name: 'Band Pull-Apart', sets: [{ lb: 30, reps: 15 }] },
    { id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 45.4 }] },
    { id: RUN, name: 'Run', type: 'cardio', sets: [{ m: 5000, s: 1800 }] },
    { id: ROW, name: 'Barbell Row', sets: [{ lb: 135, reps: 10 }] },
  ]);
  const cur = log(NOW, [
    { id: BENCH, name: 'Bench Press', sets: [{ lb: 50, reps: 8 }] },
    { id: BAND, name: 'Band Pull-Apart', sets: [{ lb: 50, reps: 18 }] },
    { id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 45.2 }] },
    { id: RUN, name: 'Run', type: 'cardio', sets: [{ m: 4996, s: 1800 }] },
    { id: SWAP, name: 'Leg Press', sets: [{ lb: 400, reps: 10 }] },
  ]);

  for (const units of [{ weight: 'kg', distance: 'mi' }, { weight: 'lb', distance: 'mi' }, { weight: 'kg', distance: 'km' }] as const) {
    it(`same badges, total and percent (${units.weight}/${units.distance})`, () => {
      const c = compareWithLastSession(cur, prev, units);
      const r = progressRecap(cur, { logs: [prev], complete: true }, units, SUMMARY_RULES);
      expect(c.exercises.map((e) => ({ id: e.exerciseId, text: e.text, tone: e.status }))).toEqual(
        r.exercises.map((e) => ({ id: e.exerciseId, text: e.badge?.text, tone: e.badge?.tone })),
      );
      expect(c.total?.thisTime.text).toBe(r.total?.text);
      expect(c.total?.lastTime?.text).toBe(r.total?.previousText);
      expect(c.total?.percentText).toBe(r.overall?.text);
    });
  }

  it('covers the summary rules: lb -> kg at 0.5, band by reps, metres hidden in miles, whole seconds', () => {
    const c = compareWithLastSession(cur, prev, { weight: 'kg', distance: 'mi' });
    expect(c.exercises.map((e) => [e.name, e.text])).toEqual([
      ['Bench Press', '+2 kg'], // 45 lb -> 20.5 kg, 50 lb -> 22.5 kg (not +2.3)
      ['Band Pull-Apart', '+3 reps'],
      ['Plank', 'Same'],
      ['Run', 'Same'],
      ['Leg Press', 'First time'],
    ]);
  });
});
