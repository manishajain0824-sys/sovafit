import { describe, expect, it } from 'vitest';
import type { StrengthPoint } from '../../src/awards/strength-series';
import type { TrackingType } from '../../src/exercises/tracking';
import type { LogBlockDoc, LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { exerciseTallies, overallChange, previousComparableLog, progressRecap, recapBadge, weightRecords } from '../../src/progress/recap';
import { KG_PER_LB } from '../../src/units/units';
import { uuid } from '../logs/fixture';

const LB = KG_PER_LB;
const TARGET = { repsMin: null, repsMax: null, weightKg: null, durationS: null, distanceM: null, inclinePct: null, level: null, toFailure: false, restSeconds: null };

/** lb: weight in pounds; kg: in kilograms. */
type SetSpec = { lb?: number; kg?: number; reps?: number; s?: number; m?: number; warmup?: boolean; open?: boolean };
type ExSpec = { id: string; name: string; type?: TrackingType | undefined; sets: SetSpec[] };

const set = (x: SetSpec): LogSetDoc => ({
  id: uuid(),
  setType: x.warmup ? 'warmup' : 'normal',
  target: TARGET,
  actualReps: x.reps ?? null,
  actualWeightKg: x.lb !== undefined ? x.lb * LB : (x.kg ?? null),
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

function logOf(name: string, finishedAt: string, blocks: LogBlockDoc[], workoutId: string | null = null): WorkoutLogDoc {
  return {
    id: uuid(),
    workoutId,
    name,
    status: 'completed',
    startedAt: finishedAt,
    finishedAt,
    lastActivityAt: finishedAt,
    autoFinished: false,
    revision: 1,
    notes: null,
    sections: [],
    blocks,
  };
}
const log = (name: string, finishedAt: string, exercises: ExSpec[], workoutId: string | null = null) => logOf(name, finishedAt, exercises.map(straight), workoutId);
const all = (logs: WorkoutLogDoc[]) => ({ logs, complete: true });

const CALF = 'aaaaaaaa-0000-4000-8000-000000000001';
const CURL = 'aaaaaaaa-0000-4000-8000-000000000002';
const PUSH = 'aaaaaaaa-0000-4000-8000-000000000003';
const PLANK = 'aaaaaaaa-0000-4000-8000-000000000004';
const RUN = 'aaaaaaaa-0000-4000-8000-000000000005';
const ASSIST = 'aaaaaaaa-0000-4000-8000-000000000006';
const ADDUCT = 'aaaaaaaa-0000-4000-8000-000000000007';
const T = '2026-12-01T10:00:00.000Z';

const tally = (l: WorkoutLogDoc, id: string) => exerciseTallies(l).get(id)!;
const one = (id: string, name: string, sets: SetSpec[], type?: TrackingType) => tally(log('W', T, [{ id, name, sets, type }]), id);

describe('exerciseTallies', () => {
  it('counts only done, non-warm-up sets, adds an exercise done twice and keeps the best estimated set', () => {
    const l = log('Lower', T, [
      { id: CALF, name: 'Calf Press', sets: [{ lb: 50, reps: 10, warmup: true }, { lb: 100, reps: 8 }, { lb: 200, reps: 8, open: true }] },
      { id: CALF, name: 'Calf Press', sets: [{ lb: 110, reps: 3 }] },
    ]);
    const t = tally(l, CALF);
    // 100 × 8 (≈ 126.7) beats 110 × 3 (121): the best set; 110 is still the heaviest weight.
    expect(t.best).toEqual({ weightKg: 100 * LB, reps: 8 });
    expect(t.heaviestKg).toBeCloseTo(110 * LB);
  });
  it('leaves out exercises with nothing done', () => {
    expect(exerciseTallies(log('Lower', T, [{ id: CALF, name: 'Calf Press', sets: [{ lb: 100, reps: 8, open: true }] }])).size).toBe(0);
  });
  it('reads every exercise of a superset and only the picked option of a pick-one group', () => {
    const picked = ex({ id: CALF, name: 'Calf Press', sets: [{ lb: 100, reps: 8 }] });
    const other = ex({ id: CURL, name: 'Seated Leg Curl', sets: [{ lb: 100, reps: 8 }] });
    const choice: LogBlockDoc = { id: uuid(), sectionId: null, pickedExerciseId: picked.id, kind: 'choice', exercises: [picked, other] };
    const superset: LogBlockDoc = {
      id: uuid(),
      sectionId: null,
      pickedExerciseId: null,
      kind: 'superset',
      exercises: [ex({ id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 12 }] }), ex({ id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 45 }] })],
    };
    expect([...exerciseTallies(logOf('Mixed', T, [choice, superset])).keys()]).toEqual([CALF, PUSH, PLANK]);
  });
});

describe('recapBadge', () => {
  it('says the weight first, then the reps, coloured by the estimated 1-rep max', () => {
    expect(recapBadge(one(CALF, 'Calf Press', [{ lb: 100, reps: 12 }]), one(CALF, 'Calf Press', [{ lb: 90, reps: 12 }]), 'lb')).toEqual({ text: '+10 lb', tone: 'up' });
    expect(recapBadge(one(CALF, 'Calf Press', [{ lb: 100, reps: 10 }]), one(CALF, 'Calf Press', [{ lb: 100, reps: 8 }]), 'lb')).toEqual({ text: '+2 reps', tone: 'up' });
    expect(recapBadge(one(CALF, 'Calf Press', [{ lb: 100, reps: 7 }]), one(CALF, 'Calf Press', [{ lb: 100, reps: 8 }]), 'lb')).toEqual({ text: '−1 rep', tone: 'down' });
    expect(recapBadge(one(CALF, 'Calf Press', [{ lb: 100, reps: 8 }]), one(CALF, 'Calf Press', [{ lb: 100, reps: 8 }]), 'lb')).toEqual({ text: 'Same', tone: 'same' });
    expect(recapBadge(one(CALF, 'Calf Press', [{ lb: 100, reps: 8 }]), null, 'lb')).toEqual({ text: 'First time', tone: 'first' });
  });
  it('reads kilograms in kilograms', () => {
    expect(recapBadge(one(CALF, 'Calf Press', [{ kg: 60, reps: 8 }]), one(CALF, 'Calf Press', [{ kg: 57.5, reps: 8 }]), 'kg')).toEqual({ text: '+2.5 kg', tone: 'up' });
  });
  it('does not call a heavier weight for far fewer reps progress', () => {
    // 105 × 1 (105) after 100 × 10 (≈ 133): the weight went up, the set got weaker.
    expect(recapBadge(one(CURL, 'Seated Leg Curl', [{ lb: 105, reps: 1 }]), one(CURL, 'Seated Leg Curl', [{ lb: 100, reps: 10 }]), 'lb')).toEqual({ text: '+5 lb', tone: 'down' });
  });
  it('does not call a lighter weight for more reps a step back when the set is as strong', () => {
    // 105 × 12 (147) after 115 × 8 (≈ 145.7): lighter, but stronger.
    expect(recapBadge(one(CURL, 'Seated Leg Curl', [{ lb: 105, reps: 12 }]), one(CURL, 'Seated Leg Curl', [{ lb: 115, reps: 8 }]), 'lb')).toEqual({ text: '−10 lb', tone: 'up' });
    // Any drop in the estimated max (even 1.4%) shows the step-back (muted red) colour, text unchanged (owner, 11 Dec).
    expect(recapBadge(one(CURL, 'Seated Leg Curl', [{ lb: 100, reps: 10 }]), one(CURL, 'Seated Leg Curl', [{ lb: 104, reps: 9 }]), 'lb')).toEqual({ text: '−4 lb', tone: 'down' });
    // Lighter for the same reps: a real step back.
    expect(recapBadge(one(ADDUCT, 'Thigh Adductor', [{ lb: 60, reps: 12 }]), one(ADDUCT, 'Thigh Adductor', [{ lb: 70, reps: 12 }]), 'lb')).toEqual({ text: '−10 lb', tone: 'down' });
  });
  it('reads an assisted lift by reps, then by less help', () => {
    expect(recapBadge(one(ASSIST, 'Assisted Pull-Up', [{ lb: 40, reps: 8 }]), one(ASSIST, 'Assisted Pull-Up', [{ lb: 50, reps: 8 }]), 'lb')).toEqual({ text: '−10 lb assist', tone: 'up' });
    expect(recapBadge(one(ASSIST, 'Assisted Pull-Up', [{ lb: 40, reps: 6 }]), one(ASSIST, 'Assisted Pull-Up', [{ lb: 50, reps: 8 }]), 'lb')).toEqual({ text: '−2 reps', tone: 'down' });
  });
  it('reads bodyweight, timed and distance exercises by their own measure', () => {
    expect(recapBadge(one(PUSH, 'Push-Up', [{ reps: 15 }], 'reps'), one(PUSH, 'Push-Up', [{ reps: 12 }], 'reps'), 'lb')).toEqual({ text: '+3 reps', tone: 'up' });
    expect(recapBadge(one(PLANK, 'Plank', [{ s: 75 }], 'time'), one(PLANK, 'Plank', [{ s: 60 }], 'time'), 'lb')).toEqual({ text: '+15 s', tone: 'up' });
    expect(recapBadge(one(PLANK, 'Plank', [{ s: 60 }], 'time'), one(PLANK, 'Plank', [{ s: 90 }], 'time'), 'lb')).toEqual({ text: '−30 s', tone: 'down' });
    expect(recapBadge(one(RUN, 'Run', [{ m: 1200 }], 'distance'), one(RUN, 'Run', [{ m: 1000 }], 'distance'), { weight: 'kg', distance: 'km' })).toEqual({ text: '+200 m', tone: 'up' });
  });
  it('says First time when the exercise was measured another way last time', () => {
    // Weighted now, bodyweight (reps only) before, and the other way round.
    const weighted = one(PUSH, 'Push-Up', [{ lb: 20, reps: 10 }]);
    const bodyweight = one(PUSH, 'Push-Up', [{ reps: 15 }], 'reps');
    expect(weighted.best).not.toBeNull();
    expect(recapBadge(one(CALF, 'Leg Raise', [{ lb: 20, reps: 10 }]), one(CALF, 'Leg Raise', [{ reps: 15 }], 'reps'), 'lb')).toEqual({ text: 'First time', tone: 'first' });
    expect(recapBadge(one(CALF, 'Leg Raise', [{ reps: 15 }], 'reps'), one(CALF, 'Leg Raise', [{ lb: 20, reps: 10 }]), 'lb')).toEqual({ text: 'First time', tone: 'first' });
    expect(bodyweight.best).toBeNull();
  });
});

describe('previousComparableLog', () => {
  it('prefers the same planned workout, then the same name', () => {
    const now = log('Lower Body', '2026-12-08T10:00:00.000Z', [], 'bbbbbbbb-0000-4000-8000-000000000001');
    const planned = log('Leg day', '2026-12-01T10:00:00.000Z', [], 'bbbbbbbb-0000-4000-8000-000000000001');
    const named = log('lower body ', '2026-12-05T10:00:00.000Z', []);
    const other = log('Upper Body', '2026-12-06T10:00:00.000Z', []);
    const later = log('Lower Body', '2026-12-09T10:00:00.000Z', []);
    expect(previousComparableLog(now, [other, named, planned, later, now])?.id).toBe(planned.id);
    expect(previousComparableLog(log('Lower Body', '2026-12-08T10:00:00.000Z', []), [other, named, later])?.id).toBe(named.id);
    expect(previousComparableLog(now, [other])).toBeNull();
  });
  it('compares finish times as moments, whatever their offset', () => {
    const now = log('Lower Body', '2026-12-07T22:00:00.000Z', []);
    // 01:00 on the 8th at +05:00 is 20:00 UTC on the 7th: before `now`.
    const earlier = log('Lower Body', '2026-12-08T01:00:00+05:00', []);
    expect(previousComparableLog(now, [earlier])?.id).toBe(earlier.id);
  });
});

describe('progressRecap', () => {
  const last = log('Lower Body', '2026-12-01T10:00:00.000Z', [
    { id: CALF, name: 'Calf Press', sets: [{ lb: 90, reps: 12 }, { lb: 90, reps: 12 }] },
    { id: CURL, name: 'Seated Leg Curl', sets: [{ lb: 115, reps: 8 }] },
  ]);
  const now = log('Lower Body', '2026-12-08T10:00:00.000Z', [
    { id: CALF, name: 'Calf Press', sets: [{ lb: 100, reps: 12 }, { lb: 100, reps: 12 }] },
    { id: CURL, name: 'Seated Leg Curl', sets: [{ lb: 105, reps: 12 }] },
    { id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 60 }] },
  ]);

  it('compares the total, each exercise and the overall change with last time (pounds)', () => {
    const r = progressRecap(now, all([last]), 'lb');
    expect(r.total).toMatchObject({ metric: 'load', value: '3,660', unit: 'lb', text: '3,660 lb', previousText: '3,080 lb', up: true });
    expect(r.overall).toEqual({ percent: 18.8, text: '+18.8%', tone: 'up' });
    expect(r.compared).toBe(true);
    const [calf, curl, plank] = r.exercises;
    expect(calf).toMatchObject({ metric: 'load', best: '100 lb × 12', lastBest: '90 lb × 12', badge: { text: '+10 lb', tone: 'up' } });
    // The bars are the badge's own measure (estimated 1RM), so they agree with it.
    expect(calf!.current).toBeGreaterThan(calf!.previous!);
    expect(curl!.badge).toEqual({ text: '−10 lb', tone: 'up' });
    expect(curl!.current).toBeGreaterThan(curl!.previous!);
    expect(plank).toMatchObject({ metric: 'time', best: '1:00', previous: null, lastBest: null, badge: { text: 'First time', tone: 'first' } });
  });
  it('compares each exercise with the last time it was done, even in another workout', () => {
    const upper = log('Upper Body', '2026-12-05T10:00:00.000Z', [{ id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 45 }] }]);
    const r = progressRecap(now, all([last, upper]), 'lb');
    expect(r.exercises[2]).toMatchObject({ badge: { text: '+15 s', tone: 'up' }, previous: 45, current: 60 });
    expect(r.total!.previousText).toBe('3,080 lb');
  });
  it('shows a first time with no comparison, no bars and no percentage', () => {
    const r = progressRecap(now, all([]), 'lb');
    expect(r.total).toMatchObject({ previous: null, previousText: null, up: false });
    expect(r.overall).toBeNull();
    expect(r.compared).toBe(false);
    expect(r.exercises.every((e) => e.badge?.tone === 'first' && e.previous === null)).toBe(true);
  });
  it('never says First time when the history read may be cut short (more than the logs read)', () => {
    const others = Array.from({ length: 30 }, (_, i) => log(`Other ${i}`, `2026-11-${String(i + 1).padStart(2, '0')}T10:00:00.000Z`, [{ id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 10 }] }]));
    const cut = progressRecap(now, { logs: others, complete: false }, 'lb');
    expect(cut.exercises.every((e) => e.badge === null && e.previous === null)).toBe(true);
    // Found in the logs read: compared as usual even when cut short.
    expect(progressRecap(now, { logs: [...others, last], complete: false }, 'lb').exercises[0]!.badge).toEqual({ text: '+10 lb', tone: 'up' });
  });
  it('compares nothing while earlier workouts are unknown', () => {
    const r = progressRecap(now, null, 'lb');
    expect(r.overall).toBeNull();
    expect(r.exercises.every((e) => e.badge === null && e.previous === null)).toBe(true);
  });
  it('never compares with itself or a later workout', () => {
    expect(progressRecap(last, all([last, now]), 'lb').overall).toBeNull();
  });
  it('has no last-time total or percentage when last time had no load', () => {
    const holds = log('Lower Body', '2026-12-01T10:00:00.000Z', [{ id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 45 }] }]);
    const r = progressRecap(now, all([holds]), 'lb');
    expect(r.total).toMatchObject({ previous: null, previousText: null });
    expect(r.overall).toBeNull();
  });
  it('totals reps for a bodyweight workout', () => {
    const a = log('Calisthenics', '2026-12-01T10:00:00.000Z', [{ id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 10 }, { reps: 10 }] }]);
    const b = log('Calisthenics', '2026-12-08T10:00:00.000Z', [{ id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 12 }, { reps: 10 }] }]);
    const r = progressRecap(b, all([a]), 'kg');
    expect(r.total).toMatchObject({ metric: 'reps', value: '22', unit: 'reps', previousText: '20 reps', up: true });
    expect(r.overall?.text).toBe('+10%');
    expect(r.exercises[0]).toMatchObject({ badge: { text: '+2 reps', tone: 'up' }, current: 12, previous: 10 });
  });
  it('has no total for a workout of only holds and runs', () => {
    expect(progressRecap(log('Cardio', T, [{ id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 60 }] }]), all([]), 'kg').total).toBeNull();
  });
});

describe('overallChange', () => {
  it('rounds to one decimal with a real minus, and has none without a last total', () => {
    expect(overallChange(27780, 26260)).toEqual({ percent: 5.8, text: '+5.8%', tone: 'up' });
    expect(overallChange(900, 1000)).toEqual({ percent: -10, text: '−10%', tone: 'down' });
    expect(overallChange(1000, 1000)).toEqual({ percent: 0, text: '0%', tone: 'same' });
    expect(overallChange(1000, 0)).toBeNull();
  });
});

describe('weightRecords', () => {
  const point = (date: string, lb: number, reps: number, logId: string): StrengthPoint => ({
    date,
    e1rmKg: 0,
    bestSet: { weightKg: lb * LB, reps },
    heaviestSet: { weightKg: lb * LB, reps },
    logId,
  });
  const today = log('Lower Body', '2026-12-08T10:00:00.000Z', [
    { id: CALF, name: 'Calf Press', sets: [{ lb: 110, reps: 8 }] },
    { id: CURL, name: 'Leg Extensions', sets: [{ lb: 100, reps: 10 }] },
    { id: PUSH, name: 'Chest Press', sets: [{ lb: 50, reps: 10 }] },
  ]);
  it('tags only a weight above every earlier workout, never more reps at the same weight or a first time', () => {
    const history = new Map([
      [CALF, [point('2026-12-01', 100, 8, 'a'), point('2026-12-08', 110, 8, today.id)]],
      [CURL, [point('2026-11-24', 90, 8, 'a'), point('2026-12-01', 100, 8, 'b')]],
    ]);
    expect([...weightRecords(today, history, 'UTC')]).toEqual([CALF]);
    expect(weightRecords(today, null, 'UTC').size).toBe(0);
  });
});
