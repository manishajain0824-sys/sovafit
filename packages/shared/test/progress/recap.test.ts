import { describe, expect, it } from 'vitest';
import type { TrackingType } from '../../src/exercises/tracking';
import type { LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { exerciseTallies, overallChange, previousComparableLog, progressRecap, recapBadge } from '../../src/progress/recap';
import { KG_PER_LB } from '../../src/units/units';
import { uuid } from '../logs/fixture';

const LB = KG_PER_LB;
const TARGET = { repsMin: null, repsMax: null, weightKg: null, durationS: null, distanceM: null, inclinePct: null, level: null, toFailure: false, restSeconds: null };

type SetSpec = { lb?: number; reps?: number; s?: number; m?: number; warmup?: boolean; open?: boolean };
type ExSpec = { id: string; name: string; type?: TrackingType | undefined; sets: SetSpec[] };

const set = (x: SetSpec): LogSetDoc => ({
  id: uuid(),
  setType: x.warmup ? 'warmup' : 'normal',
  target: TARGET,
  actualReps: x.reps ?? null,
  actualWeightKg: x.lb !== undefined ? x.lb * LB : null,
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

function log(name: string, finishedAt: string, exercises: ExSpec[], workoutId: string | null = null): WorkoutLogDoc {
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
    blocks: exercises.map((e) => ({ id: uuid(), sectionId: null, pickedExerciseId: null, kind: 'straight', exercises: [ex(e)] })),
  };
}

const CALF = 'aaaaaaaa-0000-4000-8000-000000000001';
const CURL = 'aaaaaaaa-0000-4000-8000-000000000002';
const PUSH = 'aaaaaaaa-0000-4000-8000-000000000003';
const PLANK = 'aaaaaaaa-0000-4000-8000-000000000004';
const CARRY = 'aaaaaaaa-0000-4000-8000-000000000005';
const ASSIST = 'aaaaaaaa-0000-4000-8000-000000000006';

const tally = (l: WorkoutLogDoc, id: string) => exerciseTallies(l).get(id)!;

describe('exerciseTallies', () => {
  it('counts only done, non-warm-up sets and adds an exercise done twice', () => {
    const l = log('Lower', '2026-12-01T10:00:00.000Z', [
      { id: CALF, name: 'Calf Press', sets: [{ lb: 50, reps: 10, warmup: true }, { lb: 100, reps: 8 }, { lb: 100, reps: 8, open: true }] },
      { id: CALF, name: 'Calf Press', sets: [{ lb: 110, reps: 6 }] },
    ]);
    const t = tally(l, CALF);
    expect(Math.round(t.volumeKg / LB)).toBe(800 + 660);
    expect(t.top).toEqual({ weightKg: 110 * LB, reps: 6 });
    expect(t.reps).toBe(14);
  });
  it('leaves out exercises with nothing done', () => {
    const l = log('Lower', '2026-12-01T10:00:00.000Z', [{ id: CALF, name: 'Calf Press', sets: [{ lb: 100, reps: 8, open: true }] }]);
    expect(exerciseTallies(l).size).toBe(0);
  });
});

describe('recapBadge', () => {
  const one = (id: string, name: string, sets: SetSpec[], type?: TrackingType) => tally(log('W', '2026-12-01T10:00:00.000Z', [{ id, name, sets, type }]), id);

  it('says weight first, then reps, then Same', () => {
    expect(recapBadge(one(CALF, 'Calf Press', [{ lb: 110, reps: 8 }]), one(CALF, 'Calf Press', [{ lb: 100, reps: 8 }]), 'lb')).toEqual({ text: '+10 lb', tone: 'up' });
    expect(recapBadge(one(CALF, 'Calf Press', [{ lb: 100, reps: 10 }]), one(CALF, 'Calf Press', [{ lb: 100, reps: 8 }]), 'lb')).toEqual({ text: '+2 reps', tone: 'up' });
    expect(recapBadge(one(CALF, 'Calf Press', [{ lb: 100, reps: 7 }]), one(CALF, 'Calf Press', [{ lb: 100, reps: 8 }]), 'lb')).toEqual({ text: '−1 rep', tone: 'down' });
    expect(recapBadge(one(CALF, 'Calf Press', [{ lb: 100, reps: 8 }]), one(CALF, 'Calf Press', [{ lb: 100, reps: 8 }]), 'lb')).toEqual({ text: 'Same', tone: 'same' });
    expect(recapBadge(one(CALF, 'Calf Press', [{ lb: 100, reps: 8 }]), null, 'lb')).toEqual({ text: 'First time', tone: 'first' });
  });
  it('does not call a lighter weight for more reps a step back when the set is as strong', () => {
    // 95 × 12 (e1RM ≈ 133) beats 115 × 8 (≈ 145)? No: that is down. 105 × 12 (≈ 147) beats it: up.
    expect(recapBadge(one(CURL, 'Seated Leg Curl', [{ lb: 105, reps: 12 }]), one(CURL, 'Seated Leg Curl', [{ lb: 115, reps: 8 }]), 'lb')).toEqual({ text: '+4 reps', tone: 'up' });
    expect(recapBadge(one(CURL, 'Seated Leg Curl', [{ lb: 95, reps: 12 }]), one(CURL, 'Seated Leg Curl', [{ lb: 115, reps: 8 }]), 'lb')).toEqual({ text: '−20 lb', tone: 'down' });
    // Within 2%: about even, shown neutral.
    expect(recapBadge(one(CURL, 'Seated Leg Curl', [{ lb: 100, reps: 10 }]), one(CURL, 'Seated Leg Curl', [{ lb: 104, reps: 9 }]), 'lb')).toEqual({ text: '+1 rep', tone: 'same' });
    // Lighter and fewer reps: down.
    expect(recapBadge(one(CURL, 'Seated Leg Curl', [{ lb: 95, reps: 8 }]), one(CURL, 'Seated Leg Curl', [{ lb: 115, reps: 8 }]), 'lb')).toEqual({ text: '−20 lb', tone: 'down' });
  });
  it('treats less help on an assisted lift as progress', () => {
    expect(recapBadge(one(ASSIST, 'Assisted Pull-Up', [{ lb: 40, reps: 8 }]), one(ASSIST, 'Assisted Pull-Up', [{ lb: 50, reps: 8 }]), 'lb')).toEqual({ text: '−10 lb assist', tone: 'up' });
  });
  it('reads bodyweight, timed and distance exercises by their own measure', () => {
    expect(recapBadge(one(PUSH, 'Push-Up', [{ reps: 15 }], 'reps'), one(PUSH, 'Push-Up', [{ reps: 12 }], 'reps'), 'lb')).toEqual({ text: '+3 reps', tone: 'up' });
    expect(recapBadge(one(PLANK, 'Plank', [{ s: 75 }], 'time'), one(PLANK, 'Plank', [{ s: 60 }], 'time'), 'lb')).toEqual({ text: '+15 s', tone: 'up' });
    expect(recapBadge(one(PLANK, 'Plank', [{ s: 60 }], 'time'), one(PLANK, 'Plank', [{ s: 90 }], 'time'), 'lb')).toEqual({ text: '−30 s', tone: 'down' });
    expect(recapBadge(one(CARRY, 'Run', [{ m: 1200 }], 'distance'), one(CARRY, 'Run', [{ m: 1000 }], 'distance'), { weight: 'kg', distance: 'km' })).toEqual({ text: '+200 m', tone: 'up' });
  });
});

describe('previousComparableLog', () => {
  it('finds the last time the same workout was done, by plan or by name', () => {
    const now = log('Lower Body', '2026-12-08T10:00:00.000Z', []);
    const older = log('lower body ', '2026-12-01T10:00:00.000Z', []);
    const other = log('Upper Body', '2026-12-05T10:00:00.000Z', []);
    const later = log('Lower Body', '2026-12-09T10:00:00.000Z', []);
    expect(previousComparableLog(now, [other, older, later, now])?.id).toBe(older.id);
    const planned = log('Renamed', '2026-12-03T10:00:00.000Z', [], 'bbbbbbbb-0000-4000-8000-000000000001');
    const again = log('Leg day', '2026-12-08T10:00:00.000Z', [], 'bbbbbbbb-0000-4000-8000-000000000001');
    expect(previousComparableLog(again, [planned])?.id).toBe(planned.id);
    expect(previousComparableLog(now, [other])).toBeNull();
  });
});

describe('progressRecap', () => {
  const last = log('Lower Body', '2026-12-01T10:00:00.000Z', [
    { id: CALF, name: 'Calf Press', sets: [{ lb: 100, reps: 8 }, { lb: 100, reps: 8 }] },
    { id: CURL, name: 'Seated Leg Curl', sets: [{ lb: 115, reps: 8 }] },
  ]);
  const now = log('Lower Body', '2026-12-08T10:00:00.000Z', [
    { id: CALF, name: 'Calf Press', sets: [{ lb: 110, reps: 8 }, { lb: 110, reps: 8 }] },
    { id: CURL, name: 'Seated Leg Curl', sets: [{ lb: 105, reps: 12 }] },
    { id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 60 }] },
  ]);

  it('compares the total, each exercise and the overall change with last time', () => {
    const r = progressRecap(now, [last], 'lb');
    expect(r.total).toMatchObject({ metric: 'load', value: '3,020', unit: 'lb', text: '3,020 lb', previousText: '2,520 lb', up: true });
    expect(r.overall).toEqual({ percent: 19.8, text: '+19.8%', tone: 'up' });
    const [calf, curl, plank] = r.exercises;
    expect(calf).toMatchObject({ metric: 'load', best: '110 lb × 8', lastBest: '100 lb × 8', badge: { text: '+10 lb', tone: 'up' } });
    expect(Math.round(calf!.current / LB)).toBe(1760);
    expect(Math.round(calf!.previous! / LB)).toBe(1600);
    expect(curl!.badge).toEqual({ text: '+4 reps', tone: 'up' });
    expect(plank).toMatchObject({ metric: 'time', best: '1:00', previous: null, lastBest: null, badge: { text: 'First time', tone: 'first' } });
  });
  it('compares each exercise with the last time it was done, even in another workout', () => {
    const upper = log('Upper Body', '2026-12-05T10:00:00.000Z', [{ id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 45 }] }]);
    const r = progressRecap(now, [last, upper], 'lb');
    expect(r.exercises[2]!.badge).toEqual({ text: '+15 s', tone: 'up' });
    expect(r.exercises[2]!.previous).toBe(45);
    // The total still compares with the same workout.
    expect(r.total!.previousText).toBe('2,520 lb');
  });
  it('shows a first time with no comparison and no percentage', () => {
    const r = progressRecap(now, [], 'lb');
    expect(r.total).toMatchObject({ previous: null, previousText: null, up: false });
    expect(r.overall).toBeNull();
    expect(r.exercises.every((e) => e.badge?.tone === 'first' && e.previous === null)).toBe(true);
  });
  it('compares nothing while earlier workouts are unknown', () => {
    const r = progressRecap(now, null, 'lb');
    expect(r.overall).toBeNull();
    expect(r.exercises.every((e) => e.badge === null && e.previous === null)).toBe(true);
  });
  it('never compares with itself or a later workout', () => {
    const r = progressRecap(last, [last, now], 'lb');
    expect(r.overall).toBeNull();
  });
  it('totals reps for a bodyweight workout', () => {
    const a = log('Calisthenics', '2026-12-01T10:00:00.000Z', [{ id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 10 }, { reps: 10 }] }]);
    const b = log('Calisthenics', '2026-12-08T10:00:00.000Z', [{ id: PUSH, name: 'Push-Up', type: 'reps', sets: [{ reps: 12 }, { reps: 10 }] }]);
    const r = progressRecap(b, [a], 'kg');
    expect(r.total).toMatchObject({ metric: 'reps', value: '22', unit: 'reps', previousText: '20 reps', up: true });
    expect(r.overall?.text).toBe('+10%');
    expect(r.exercises[0]!.badge).toEqual({ text: '+2 reps', tone: 'up' });
  });
  it('has no total for a workout of only holds and runs', () => {
    const b = log('Cardio', '2026-12-08T10:00:00.000Z', [{ id: PLANK, name: 'Plank', type: 'time', sets: [{ s: 60 }] }]);
    expect(progressRecap(b, [], 'kg').total).toBeNull();
  });
});

describe('overallChange', () => {
  it('rounds to one decimal with a real minus', () => {
    expect(overallChange(27780, 26260)).toEqual({ percent: 5.8, text: '+5.8%', tone: 'up' });
    expect(overallChange(900, 1000)).toEqual({ percent: -10, text: '−10%', tone: 'down' });
    expect(overallChange(1000, 1000)).toEqual({ percent: 0, text: '0%', tone: 'same' });
  });
});
