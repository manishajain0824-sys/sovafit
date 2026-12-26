import { describe, expect, it } from 'vitest';
import { keysToForget } from './device-cache-keys';
import {
  addedDays,
  buildHub,
  hubCacheKey,
  lastExerciseKey,
  parseFoodRangeCache,
  parseHubCache,
  prKeys,
  type HubData,
  updatingRetryDelay,
} from './progress-hub-logic';

const log = (id: string, finishedAt: string, workoutId: string | null, planned: boolean, exerciseId = 'sq') => ({
  id,
  workoutId,
  name: 'W',
  status: 'completed' as const,
  startedAt: finishedAt,
  finishedAt,
  lastActivityAt: finishedAt,
  autoFinished: false,
  revision: 0,
  notes: null,
  sections: [],
  blocks: [
    {
      id: `b${id}`,
      sectionId: null,
      pickedExerciseId: null,
      kind: 'straight' as const,
      exercises: [
        {
          id: `e${id}`,
          exerciseId,
          exerciseName: 'Squat',
          trackingType: 'weight_reps' as const,
          plannedWorkoutExerciseId: planned ? 'pwe' : null,
          swappedFromExerciseId: null,
          note: null,
          substituteId: null,
          substituteOptions: [],
          sets: [
            {
              id: `s${id}`,
              setType: 'normal' as const,
              target: { repsMin: null, repsMax: null, weightKg: null, durationS: null, distanceM: null, toFailure: false, restSeconds: null },
              actualReps: 5,
              actualWeightKg: 100,
              actualDurationS: null,
              actualDistanceM: null,
              completedAt: finishedAt,
            },
          ],
        },
      ],
    },
  ],
});

const hub = (): HubData =>
  buildHub({
    logs: [log('l1', '2026-11-02T10:00:00.000Z', 'w1', true), log('l2', '2026-11-04T10:00:00.000Z', null, false)],
    muscles: { sq: 'quadriceps' },
    workouts: [],
    assignments: [],
    records: [],
    awardPrs: [{ logId: 'l2', prs: [{ logId: 'l2', exerciseId: 'sq', achievedAt: '2026-11-04T10:00:00Z' }] }],
    userId: 'u1',
    timeZone: 'UTC',
  });

describe('buildHub', () => {
  it('keeps each exercise’s series, muscle and recent sessions, and which workouts were added', () => {
    const h = hub();
    expect(h.exercises).toHaveLength(1);
    expect(h.exercises[0]).toMatchObject({ exerciseId: 'sq', name: 'Squat', muscle: 'quadriceps' });
    expect(h.exercises[0].points.map((p) => p.date)).toEqual(['2026-11-02', '2026-11-04']);
    expect(h.exercises[0].sessions.map((s) => s.logId)).toEqual(['l2', 'l1']);
    expect(addedDays(h)).toEqual(['2026-11-04']);
    expect(h.finished.map((f) => f.day)).toEqual(['2026-11-02', '2026-11-04']);
    // Whether the server has awarded each one yet (shared progressFacts shows "Updating…" until it has).
    expect(h.finished.map((f) => [f.logId, f.awarded])).toEqual([['l1', false], ['l2', true]]);
    expect([...prKeys(h)]).toEqual(['l2|sq']);
    // The Strength screen's heaviest-weight headline and session rows read these.
    expect(h.exercises[0].points.map((p) => p.logId)).toEqual(['l1', 'l2']);
    expect(h.exercises[0].points[0]?.heaviestSet).toBeDefined();
  });
});

describe('buildHub: a coach copy from "From your coach"', () => {
  it('counts an unplanned log that links to a plan as a day the client added (Consistency keeps it)', () => {
    const h = buildHub({
      logs: [log('copy', '2026-11-05T10:00:00.000Z', null, true)],
      muscles: {},
      workouts: [],
      assignments: [],
      records: [],
      awardPrs: [],
      userId: 'u1',
      timeZone: 'UTC',
    });
    expect(h.finished.map((f) => [f.logId, f.planned])).toEqual([['copy', false]]);
    expect(addedDays(h)).toEqual(['2026-11-05']);
  });
});

describe('buildHub: a swapped workout the client did', () => {
  const swapLog = { logId: 'swap', replacesWorkoutId: 'w-planned', name: 'W', own: false, finishedAt: '2026-11-05T10:00:00.000Z' };
  const plannedWorkout = { id: 'w-planned', clientId: 'u1', name: 'Upper A', scheduledOn: '2026-11-05', logs: [] };
  const build = (swapLogs: (typeof swapLog)[]) =>
    buildHub({
      logs: [log('swap', '2026-11-05T10:00:00.000Z', null, false)],
      muscles: {},
      workouts: [plannedWorkout],
      swapLogs,
      assignments: [],
      records: [],
      awardPrs: [],
      userId: 'u1',
      timeZone: 'UTC',
    });
  it('counts as its planned workout done, never also as a workout the client added', () => {
    const h = build([swapLog]);
    expect(h.workouts[0]?.swap).toEqual({ name: 'W', logId: 'swap' });
    expect(h.finished.map((f) => [f.logId, f.planned])).toEqual([['swap', true]]);
    expect(addedDays(h)).toEqual([]);
  });
  it('a swap whose planned workout is not loaded stays a workout the client added', () => {
    const h = build([{ ...swapLog, replacesWorkoutId: 'w-elsewhere' }]);
    expect(h.workouts[0]?.swap).toBeUndefined();
    expect(addedDays(h)).toEqual(['2026-11-05']);
  });
});

describe('updatingRetryDelay', () => {
  it('asks again quickly at first, then once a minute', () => {
    expect([0, 1, 2, 5, 40].map(updatingRetryDelay)).toEqual([3000, 5000, 10_000, 60_000, 60_000]);
  });
});

describe('0 help on an assisted exercise', () => {
  const withSet = (name: string, kg: number | null) => {
    const l = log('l3', '2026-11-05T10:00:00.000Z', null, false);
    const e = l.blocks[0].exercises[0];
    Object.assign(e, { exerciseName: name });
    Object.assign(e.sets[0], { actualWeightKg: kg, actualReps: 8, completedAt: '2026-11-05T10:00:00.000Z' });
    return buildHub({ logs: [l], muscles: {}, workouts: [], assignments: [], records: [], awardPrs: [], userId: 'u1', timeZone: 'UTC' });
  };
  it('is kept beside the series, and in the saved copy; an empty weight or another exercise is not', () => {
    const h = withSet('Assisted Pull-Up', 0);
    expect(h.zeroHelp).toEqual({ sq: [{ at: '2026-11-05T10:00:00.000Z', logId: 'l3' }] });
    expect(h.exercises).toEqual([]);
    expect(parseHubCache(JSON.stringify(h))?.zeroHelp).toEqual(h.zeroHelp);
    expect(withSet('Assisted Pull-Up', null).zeroHelp).toEqual({});
    expect(withSet('Barbell Squat', 0).zeroHelp).toEqual({});
  });
});

describe('the saved copies', () => {
  it('reads back the hub and ignores junk or another version', () => {
    const h = hub();
    expect(parseHubCache(JSON.stringify(h))).toEqual(h);
    expect(parseHubCache(null)).toBeNull();
    expect(parseHubCache('nope')).toBeNull();
    expect(parseHubCache(JSON.stringify({ ...h, version: 0 }))).toBeNull();
    expect(parseHubCache(JSON.stringify({ ...h, exercises: 'x' }))).toBeNull();
  });
  it('still reads a hub saved by an older build, whose points have no heaviest set or log', () => {
    const h = hub();
    const old = { ...h, exercises: h.exercises.map((e) => ({ ...e, points: e.points.map((p) => ({ date: p.date, e1rmKg: p.e1rmKg, bestSet: p.bestSet })) })) };
    expect(parseHubCache(JSON.stringify(old))?.exercises[0]?.points).toHaveLength(2);
  });
  it('reads back the food range', () => {
    const f = { meals: [{ eatenOn: '2026-11-02', hasPhoto: false, macros: { calories: 1, protein: null, carbs: null, fat: null } }], targets: null };
    expect(parseFoodRangeCache(JSON.stringify(f))).toEqual(f);
    expect(parseFoodRangeCache(JSON.stringify({ meals: 3 }))).toBeNull();
  });
  it('is forgotten on sign out, with the remembered exercise', () => {
    expect(keysToForget([hubCacheKey('u1', 'w1'), lastExerciseKey('u1'), hubCacheKey('u2', 'w1')])).toEqual([
      hubCacheKey('u1', 'w1'),
      lastExerciseKey('u1'),
      hubCacheKey('u2', 'w1'),
    ]);
  });
});
