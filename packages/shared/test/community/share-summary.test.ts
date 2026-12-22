import { toKg, type LogBlockDoc, type LogExerciseDoc, type LogSetDoc, type TrackingType, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { buildSummaryView } from '../../src/workouts/summary-view';
import { ShareExercises, ShareSummary, shareSummary, shareSummaryView } from '../../src/community/share-summary';


let counter = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

const TARGET = {
  repsMin: null,
  repsMax: null,
  weightKg: null,
  durationS: null,
  distanceM: null,
  inclinePct: null,
  level: null,
  toFailure: false,
  restSeconds: null,
};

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

const times = (n: number, s: SetSpec): SetSpec[] => Array.from({ length: n }, () => s);

const LB_UNITS = { weight: 'lb', distance: 'mi' } as const;
const UNITS = [LB_UNITS, { weight: 'kg', distance: 'km' } as const] as const;
const earlierLog = log('2026-11-24T10:00:00.000Z', [
  { id: BENCH, name: 'Bench Press', sets: times(3, { lb: 135, reps: 8 }) },
  { id: SQUAT, name: 'Squat', sets: times(3, { lb: 185, reps: 5 }) },
]);
const finished = log('2026-12-01T10:00:00.000Z', [
  { id: BENCH, name: 'Bench Press', sets: times(3, { lb: 145, reps: 8 }) },
  { id: SQUAT, name: 'Squat', sets: times(3, { lb: 185, reps: 5 }) },
  { id: ROW, name: 'Row', sets: times(2, { lb: 95, reps: 10 }) },
]);

describe('the summary a shared workout card carries', () => {
  for (const units of UNITS) {
    it(`draws exactly the author's own summary in ${units.weight}`, () => {
      const { summary, exercises } = shareSummary(finished, [earlierLog]);
      const mine = buildSummaryView(finished, [earlierLog], units);
      expect(shareSummaryView(summary, exercises, units)).toEqual(mine);
    });
  }

  it('is the same after a round trip through JSON and the card schema', () => {
    const { summary, exercises } = shareSummary(finished, [earlierLog]);
    const stored = JSON.parse(JSON.stringify({ summary, exercises })) as { summary: unknown; exercises: unknown };
    const view = shareSummaryView(ShareSummary.parse(stored.summary), ShareExercises.parse(stored.exercises), LB_UNITS);
    expect(view).toEqual(buildSummaryView(finished, [earlierLog], LB_UNITS));
  });

  it('says first time with no earlier workout', () => {
    const { summary, exercises } = shareSummary(finished, []);
    expect(summary).toMatchObject({ hasPrevious: false, previous: null, up: 0 });
    expect(shareSummaryView(summary, exercises, LB_UNITS)).toEqual(buildSummaryView(finished, [], LB_UNITS));
  });

  it('keeps the headline and the total, and drops the rows, without the exercise list', () => {
    const { summary } = shareSummary(finished, [earlierLog]);
    const mine = buildSummaryView(finished, [earlierLog], LB_UNITS);
    const view = shareSummaryView(summary, null, LB_UNITS);
    expect(view.rows).toEqual([]);
    expect(view.hero).toEqual(mine.hero);
    expect(view.compare).toEqual(mine.compare);
    expect(view.stats).toEqual(mine.stats);
  });

  it('carries only kg and counts, never text or ids of the log, the client or the coach', () => {
    const { summary, exercises } = shareSummary(finished, [earlierLog]);
    const text = JSON.stringify({ summary, exercises });
    expect(text).not.toContain(finished.id);
    expect(text).not.toContain('Full Body Strong');
    expect(Object.keys(summary).sort()).toEqual(['current', 'hasPrevious', 'metric', 'previous', 'same', 'total', 'up']);
  });
});

describe('card request switch', () => {
  it('accepts the optional exercises switch on a workout request only as a boolean', async () => {
    const { parseCardRequest } = await import('../../src/community/schema');
    const id = '11111111-1111-4111-8111-111111111111';
    expect(parseCardRequest({ kind: 'workout', logId: id })).not.toBeNull();
    expect(parseCardRequest({ kind: 'workout', logId: id, exercises: true })).not.toBeNull();
    expect(parseCardRequest({ kind: 'workout', logId: id, exercises: 'yes' })).toBeNull();
    expect(parseCardRequest({ kind: 'pr', logId: id, exercises: true })).toBeNull();
  });
});
