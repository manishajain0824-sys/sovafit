import { describe, expect, it } from 'vitest';
import { workoutStatuses } from './active-log-logic';
import type { LogForDay } from './log-api';
import { anyTimeFor, extrasForWeek, isLogForDay, logsForWeek, logsOfWorkout, parseCachedPlan, type CachedPlan } from './plan-cache';

const log = (over: Partial<LogForDay> = {}): LogForDay => ({
  id: 'l1',
  workoutId: 'w1',
  scheduledOn: '2026-11-09',
  status: 'completed',
  name: 'Upper A',
  startedAt: '2026-11-09T09:00:00.000Z',
  finishedAt: '2026-11-09T09:50:00.000Z',
  lastActivityAt: '2026-11-09T09:50:00.000Z',
  ...over,
});

const doc = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Upper A',
  notes: null,
  sections: [],
  blocks: [
    {
      id: '00000000-0000-4000-8000-000000000002',
      sectionId: null,
      kind: 'straight',
      exercises: [
        {
          id: '00000000-0000-4000-8000-000000000003',
          exerciseId: '00000000-0000-4000-8000-000000000004',
          exerciseName: 'Squat',
          trackingType: 'weight_reps',
          note: null,
          substitutes: [],
          sets: [
            {
              id: '00000000-0000-4000-8000-000000000005',
              setType: 'normal',
              targetRepsMin: 8,
              targetRepsMax: 8,
              targetWeightKg: 60,
              targetDurationS: null,
              targetDistanceM: null,
              toFailure: false,
              restSeconds: 90,
              note: null,
            },
          ],
        },
      ],
    },
  ],
};

const plan = (over: Partial<CachedPlan> = {}): CachedPlan =>
  ({
    weekStart: '2026-11-09',
    week: [{ doc, scheduledOn: '2026-11-09', programName: 'Block', programDay: { week: 1, day: 1 } }],
    comingUp: [],
    logs: [log()],
    ...over,
  }) as unknown as CachedPlan;

describe('parseCachedPlan', () => {
  it('reads back the plan with the week’s logs', () => {
    const back = parseCachedPlan(JSON.stringify(plan()));
    expect(back?.week).toHaveLength(1);
    expect(back?.logs).toEqual([log()]);
  });

  it('keeps an older copy without logs readable, with none', () => {
    const old: Partial<CachedPlan> = plan();
    delete old.logs;
    expect(parseCachedPlan(JSON.stringify(old))?.logs).toEqual([]);
  });

  it('drops unreadable logs and rejects junk', () => {
    expect(parseCachedPlan(JSON.stringify(plan({ logs: [{ id: 1 } as unknown as LogForDay, log({ id: 'l2' })] })))?.logs).toEqual([
      log({ id: 'l2' }),
    ]);
    expect(parseCachedPlan('nope')).toBeNull();
    expect(parseCachedPlan(null)).toBeNull();
  });
});

describe('parseCachedPlan with measurements', () => {
  it('keeps the new tracking types, Each side and Tempo on a saved workout', () => {
    const ex = doc.blocks[0].exercises[0];
    const set0 = ex.sets[0];
    const b = (n: number, e: Record<string, unknown>) => ({ ...doc.blocks[0], id: `00000000-0000-4000-8000-00000000001${n}`, exercises: [{ ...ex, ...e }] });
    const measured = {
      ...doc,
      blocks: [
        b(0, { trackingType: 'weight_reps_time', eachSide: true, tempo: '3-1-1-0', sets: [{ ...set0, targetDurationS: 30 }] }),
        b(1, { id: '00000000-0000-4000-8000-000000000006', trackingType: 'weight', sets: [{ ...set0, id: '00000000-0000-4000-8000-000000000007', targetRepsMin: null, targetRepsMax: null }] }),
        b(2, { id: '00000000-0000-4000-8000-000000000008', trackingType: 'reps_time', sets: [{ ...set0, id: '00000000-0000-4000-8000-000000000009', targetWeightKg: null, targetDurationS: 45 }] }),
      ],
    };
    const back = parseCachedPlan(JSON.stringify(plan({ week: [{ doc: measured, scheduledOn: '2026-11-09', programName: null, programDay: null }] as unknown as CachedPlan['week'] })));
    const exercises = back?.week[0]?.doc.blocks.flatMap((x) => x.exercises) ?? [];
    expect(exercises.map((e) => e.trackingType)).toEqual(['weight_reps_time', 'weight', 'reps_time']);
    expect(exercises[0]).toMatchObject({ eachSide: true, tempo: '3-1-1-0' });
    expect(exercises[0]?.sets[0]).toMatchObject({ targetRepsMin: 8, targetWeightKg: 60, targetDurationS: 30 });
    expect(exercises[2]?.sets[0]).toMatchObject({ targetRepsMin: 8, targetDurationS: 45 });
  });
});

describe('isLogForDay', () => {
  it('accepts a log and rejects a bad status', () => {
    expect(isLogForDay(log())).toBe(true);
    expect(isLogForDay({ ...log(), status: 'weird' })).toBe(false);
  });
});

describe('logsForWeek', () => {
  it('uses the server’s logs when they could be read', () => {
    expect(logsForWeek([], plan(), '2026-11-09')).toEqual([]);
  });

  it('falls back to the saved logs of the same week when they couldn’t', () => {
    expect(logsForWeek(null, plan(), '2026-11-09')).toEqual([log()]);
    expect(logsForWeek(null, plan(), '2026-11-16')).toEqual([]);
    expect(logsForWeek(null, null, '2026-11-09')).toEqual([]);
  });
});

describe('logsOfWorkout', () => {
  it('finds the saved logs of one workout', () => {
    expect(logsOfWorkout(plan(), 'w1')).toEqual([log()]);
    expect(logsOfWorkout(plan(), 'w2')).toEqual([]);
    expect(logsOfWorkout(null, 'w1')).toEqual([]);
  });
});

describe('status with saved logs (no signal)', () => {
  it('keeps a finished workout done, so Start is not offered again', () => {
    const logs = logsForWeek(null, plan(), '2026-11-09');
    expect(workoutStatuses(logs, null)['w1']).toMatchObject({ kind: 'done', logId: 'l1' });
  });

  it('keeps a workout the coach is logging in progress', () => {
    const logs = logsForWeek(null, plan({ logs: [log({ status: 'in_progress', finishedAt: null })] }), '2026-11-09');
    expect(workoutStatuses(logs, null)['w1']).toMatchObject({ kind: 'in_progress', logId: 'l1' });
  });
});

describe('extrasForWeek (extra workouts, not on the plan)', () => {
  const x = { id: 'x1', name: 'Run', status: 'completed' as const, startedAt: 'a', finishedAt: 'b', lastActivityAt: 'b' };
  it('the server’s when read, else the saved ones of the same week (none from an old copy)', () => {
    const saved = parseCachedPlan(JSON.stringify({ weekStart: '2026-11-30', week: [], comingUp: [], logs: [], extras: [x, { id: 3 }] }));
    expect(extrasForWeek([], saved, '2026-11-30')).toEqual([]);
    expect(extrasForWeek(null, saved, '2026-11-30')).toEqual([x]);
    expect(extrasForWeek(null, saved, '2026-12-07')).toEqual([]);
    const old = parseCachedPlan(JSON.stringify({ weekStart: '2026-11-30', week: [], comingUp: [], logs: [] }));
    expect(extrasForWeek(null, old, '2026-11-30')).toEqual([]);
  });
});

describe('the Any time list in the saved plan', () => {
  const entry = { doc, createdAt: '2026-12-20T00:00:00.000Z' };
  const session = { id: 'l1', anyTimeWorkoutId: doc.id, workoutId: null, status: 'completed', startedAt: '2026-12-24T15:00:00Z', finishedAt: '2026-12-24T15:40:00Z' };
  it('round-trips the shared workouts and their sessions', () => {
    const back = parseCachedPlan(JSON.stringify(plan({ anyTime: { items: [entry], sessions: [session] } } as Partial<CachedPlan>)));
    expect(back?.anyTime?.items.map((e) => e.doc.id)).toEqual([doc.id]);
    expect(back?.anyTime?.sessions).toEqual([session]);
  });
  it('an old saved copy without the list is still read, with no list', () => {
    const back = parseCachedPlan(JSON.stringify(plan()));
    expect(back).not.toBeNull();
    expect(back?.anyTime).toBeUndefined();
    // Not known, never an empty list: the tab then says it couldn't load.
    expect(anyTimeFor(null, back)).toBeNull();
    expect(anyTimeFor({ items: [], sessions: [] }, back)).toEqual({ items: [], sessions: [] });
  });
  it('drops a damaged entry instead of refusing the whole copy', () => {
    const back = parseCachedPlan(JSON.stringify({ ...plan(), anyTime: { items: [{ doc: { nope: 1 }, createdAt: 'x' }, entry], sessions: [{ id: 3 }, session] } }));
    expect(back?.anyTime?.items).toHaveLength(1);
    expect(back?.anyTime?.sessions).toHaveLength(1);
  });
});
