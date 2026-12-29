import type { WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { extraLogDay, extraPlanLabel, extrasForDays, isExtraLog, type ExtraLog } from './extra-logs';
import { todayCards } from './today-logic';
import { weekStrip } from './workouts-plan';

const NY = 'America/New_York';
const extra = (over: Partial<ExtraLog> = {}): ExtraLog => ({
  id: 'x1',
  name: 'Morning run',
  status: 'completed',
  // 1:00 pm in New York, 30 Nov.
  startedAt: '2026-11-30T18:00:00Z',
  finishedAt: '2026-11-30T18:32:00Z',
  lastActivityAt: '2026-11-30T18:32:00Z',
  ...over,
});
/** The phone's own copy of a log (only the fields extra workouts read). */
const doc = (over: Partial<WorkoutLogDoc> = {}): WorkoutLogDoc =>
  ({
    id: 'x1',
    workoutId: null,
    name: 'Morning run',
    status: 'completed',
    startedAt: '2026-11-30T18:00:00Z',
    finishedAt: '2026-11-30T18:32:00Z',
    lastActivityAt: '2026-11-30T18:32:00Z',
    blocks: [],
    ...over,
  }) as unknown as WorkoutLogDoc;

describe('extraLogDay: the client’s own day of an extra workout', () => {
  it('started 11:50 pm, finished 12:20 am: the day it finished, as History, the streak and the coach count it', () => {
    // 11:50 pm 29 Nov and 12:20 am 30 Nov in New York.
    const late = extra({ startedAt: '2026-11-30T04:50:00Z', finishedAt: '2026-11-30T05:20:00Z' });
    expect(extraLogDay(late, NY)).toBe('2026-11-30');
  });

  it('still in progress: the day it started', () => {
    const going = extra({ status: 'in_progress', startedAt: '2026-11-30T04:50:00Z', finishedAt: null });
    expect(extraLogDay(going, NY)).toBe('2026-11-29');
  });

  it('the client’s zone, never the UTC date', () => {
    // 6:32 pm UTC on 30 Nov is already 1 Dec at 12:02 am in India, still 30 Nov in New York.
    const evening = extra({ finishedAt: '2026-11-30T18:32:00Z' });
    expect(extraLogDay(evening, 'Asia/Kolkata')).toBe('2026-12-01');
    expect(extraLogDay(evening, NY)).toBe('2026-11-30');
  });
});

describe('extrasForDays', () => {
  const DAY = '2026-11-30';

  it('keeps the server’s extra workouts of the days asked, oldest first', () => {
    const late = extra({ id: 'x2', startedAt: '2026-11-30T20:00:00Z', finishedAt: '2026-11-30T21:00:00Z' });
    const yesterday = extra({ id: 'x0', startedAt: '2026-11-29T15:00:00Z', finishedAt: '2026-11-29T16:00:00Z' });
    expect(extrasForDays([late, extra(), yesterday], { log: null }, DAY, DAY, NY).map((x) => x.id)).toEqual(['x1', 'x2']);
  });

  it('the one just finished here shows at once, before the server has it (no signal too)', () => {
    expect(extrasForDays([], { log: null, finishedLog: doc() }, DAY, DAY, NY)).toEqual([
      { id: 'x1', name: 'Morning run', status: 'completed', startedAt: doc().startedAt, finishedAt: doc().finishedAt, lastActivityAt: doc().lastActivityAt },
    ]);
  });

  it('one going on this phone shows as in progress; the phone’s copy wins over the server’s', () => {
    const server = extra({ status: 'in_progress', finishedAt: null, loggedBy: 'me' });
    const [x] = extrasForDays([server], { log: doc({ status: 'in_progress', finishedAt: null, name: 'Run + core' }) }, DAY, DAY, NY);
    expect(x).toMatchObject({ id: 'x1', status: 'in_progress', name: 'Run + core', loggedBy: 'me' });
  });

  it('a finished one still uploading (pending) counts too', () => {
    expect(extrasForDays([], { log: null, pending: [doc({ id: 'x9' })] }, DAY, DAY, NY).map((x) => x.id)).toEqual(['x9']);
  });

  it('discarded here: gone at once', () => {
    expect(extrasForDays([extra({ status: 'in_progress', finishedAt: null })], { log: doc({ status: 'discarded' }) }, DAY, DAY, NY)).toEqual([]);
  });

  it('never a planned workout’s log, nor one done instead of a planned workout (Swapped)', () => {
    const planned = doc({ id: 'p1', workoutId: '00000000-0000-4000-8000-000000000001' });
    const swapped = doc({ id: 's1', swap: { replacesWorkoutId: '00000000-0000-4000-8000-000000000002', kind: 'own' } });
    expect(extrasForDays([], { log: planned, pending: [swapped] }, DAY, DAY, NY)).toEqual([]);
  });

  it('reads saved copies leniently', () => {
    expect(isExtraLog(extra())).toBe(true);
    expect(isExtraLog({ ...extra(), status: 'discarded' })).toBe(false);
    expect(isExtraLog({ id: 'x1' })).toBe(false);
  });
});

describe('Today with extra workouts', () => {
  const base = { workoutIds: [] as string[], statuses: {}, coachWorkoutId: null, hasNext: false };

  it('only an extra workout, finished: it takes the rest day’s place, done, with "+ Add a workout" or "Next" under it', () => {
    expect(todayCards({ ...base, extras: [{ id: 'x1', status: 'completed' }] })).toEqual([
      { kind: 'extra-done', id: 'x1' },
      { kind: 'rest-none', compact: true },
    ]);
    expect(todayCards({ ...base, hasNext: true, extras: [{ id: 'x1', status: 'completed' }] })).toEqual([
      { kind: 'extra-done', id: 'x1' },
      { kind: 'rest-next', compact: true },
    ]);
  });

  it('nothing logged: still the rest day', () => {
    expect(todayCards({ ...base, extras: [] })).toEqual([{ kind: 'rest-none' }]);
    expect(todayCards({ ...base, hasNext: true })).toEqual([{ kind: 'rest-next' }]);
  });

  it('a planned workout plus an extra one: the planned card as before, then the extra', () => {
    expect(
      todayCards({ ...base, workoutIds: ['w1'], statuses: { w1: { kind: 'done' } }, extras: [{ id: 'x1', status: 'completed' }] }),
    ).toEqual([
      { kind: 'done', id: 'w1' },
      { kind: 'extra-done', id: 'x1' },
    ]);
    expect(todayCards({ ...base, workoutIds: ['w1'], extras: [{ id: 'x1', status: 'completed' }] })).toEqual([
      { kind: 'start', id: 'w1' },
      { kind: 'extra-done', id: 'x1' },
    ]);
  });

  it('an extra workout in progress: offered to resume, not the rest day', () => {
    expect(todayCards({ ...base, extras: [{ id: 'x1', status: 'in_progress' }] })).toEqual([
      { kind: 'extra-in-progress', id: 'x1' },
      { kind: 'rest-none', compact: true },
    ]);
  });
});

describe('the Workouts week strip with extra workouts', () => {
  const MON = '2026-11-30';

  it('a rest day with a finished extra workout reads done ✓; one still going, a workout day', () => {
    const days = weekStrip(MON, MON, MON, [], {}, [
      { day: '2026-11-30', status: 'completed' },
      { day: '2026-12-01', status: 'in_progress' },
    ]);
    expect(days[0]).toMatchObject({ hasWorkout: true, done: true });
    expect(days[1]).toMatchObject({ hasWorkout: true, done: false });
    expect(days[2]).toMatchObject({ hasWorkout: false, done: false });
  });

  it('a planned day keeps its ✓ while an extra workout is still going', () => {
    const done = { w1: { kind: 'done' as const, logId: 'l', durationS: 60 } };
    const days = weekStrip(MON, MON, MON, [{ id: 'w1', scheduledOn: MON }], done, [{ day: MON, status: 'in_progress' }]);
    expect(days[0]).toMatchObject({ hasWorkout: true, done: true });
  });

  it('a planned workout not done stays open whatever else was logged that day', () => {
    const days = weekStrip(MON, MON, MON, [{ id: 'w1', scheduledOn: MON }], {}, [{ day: MON, status: 'completed' }]);
    expect(days[0]).toMatchObject({ hasWorkout: true, done: false });
  });
});

describe('extraPlanLabel: what Today and Workouts call a workout that has no planned day', () => {
  it('a coach\'s Any time workout says "Any time"', () => {
    expect(extraPlanLabel(extra({ status: 'in_progress', anyTimeWorkoutId: 'a1' }))).toBe('Any time');
    expect(extraPlanLabel(extra({ anyTimeWorkoutId: 'a1' }))).toBe('Any time');
  });
  it('the client\'s own extra workout says "Not on the plan"', () => {
    expect(extraPlanLabel(extra({ status: 'in_progress' }))).toBe('Not on the plan');
    expect(extraPlanLabel(extra({ anyTimeWorkoutId: null }))).toBe('Not on the plan');
  });
});
