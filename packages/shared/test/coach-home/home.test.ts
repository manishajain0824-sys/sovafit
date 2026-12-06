import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  endingPrograms,
  todayRows,
  weekProgress,
  doneSwapLogs,
  isDealtWith,
  plannedWorkoutSwaps,
  swapLogIdsOnPlan,
  withDoneSwaps,
  workoutStatus,
  workoutSwap,
} from '../../src/coach-home/home';
import type { HomeAssignment, HomeClient, HomeLog, HomeWorkout } from '../../src/coach-home/home';

let n = 0;
function log(p: Partial<HomeLog> = {}): HomeLog {
  n += 1;
  return {
    id: `log${n}`,
    status: 'completed',
    startedAt: '2026-11-05T10:00:00Z',
    finishedAt: '2026-11-05T10:30:00Z',
    lastActivityAt: '2026-11-05T10:30:00Z',
    ...p,
  };
}
function wk(p: Partial<HomeWorkout> = {}): HomeWorkout {
  n += 1;
  return { id: `w${n}`, clientId: 'c1', name: 'Workout', scheduledOn: '2026-11-05', logs: [], ...p };
}
function client(p: Partial<HomeClient> = {}): HomeClient {
  return { id: 'c1', firstName: 'Sam', lastName: 'Lee', joinedOn: '2026-01-01', lastFinishedOn: null, ...p };
}
function asg(p: Partial<HomeAssignment> = {}): HomeAssignment {
  n += 1;
  return { id: `a${n}`, clientId: 'c1', startDate: '2026-10-01', endDate: '2026-11-05', cancelledOn: null, ...p };
}

const TODAY = '2026-11-05';

afterEach(() => vi.useRealTimers());

describe('workoutStatus', () => {
  it('is not started with no logs', () => {
    expect(workoutStatus(wk())).toEqual({ kind: 'not_started' });
  });
  it('ignores discarded logs', () => {
    expect(workoutStatus(wk({ logs: [log({ status: 'discarded' })] }))).toEqual({ kind: 'not_started' });
  });
  it('is training with an in-progress log', () => {
    const l = log({ status: 'in_progress', finishedAt: null });
    expect(workoutStatus(wk({ logs: [l] }))).toEqual({ kind: 'training', logId: l.id });
  });
  it('says who is logging the workout in progress', () => {
    const l = { ...log({ status: 'in_progress', finishedAt: null }), loggedBy: 'coach-1' };
    expect(workoutStatus(wk({ logs: [l] }))).toEqual({ kind: 'training', logId: l.id, loggedBy: 'coach-1' });
  });
  it('is done with the completed log', () => {
    const c = log();
    expect(workoutStatus(wk({ logs: [log({ status: 'discarded' }), c] }))).toMatchObject({
      kind: 'done',
      logId: c.id,
    });
  });
  it('picks the newest completed log', () => {
    const older = log({ finishedAt: '2026-11-05T09:00:00Z' });
    const newer = log({ finishedAt: '2026-11-05T11:00:00Z' });
    expect(workoutStatus(wk({ logs: [newer, older] }))).toMatchObject({ kind: 'done', logId: newer.id });
    expect(workoutStatus(wk({ logs: [older, newer] }))).toMatchObject({ kind: 'done', logId: newer.id });
  });
  it('reports the duration of that log', () => {
    const l = log({ startedAt: '2026-11-05T10:00:00Z', finishedAt: '2026-11-05T10:52:00Z' });
    expect(workoutStatus(wk({ logs: [l] }))).toEqual({ kind: 'done', logId: l.id, durationS: 3120 });
  });
  it('prefers done over training', () => {
    const c = log();
    const t = log({ status: 'in_progress', finishedAt: null });
    expect(workoutStatus(wk({ logs: [t, c] })).kind).toBe('done');
  });
});

describe('todayRows', () => {
  it('keeps only workouts scheduled today', () => {
    const a = wk({ scheduledOn: TODAY });
    const rows = todayRows([a, wk({ scheduledOn: '2026-11-04' }), wk({ scheduledOn: '2026-11-06' })], [client()], TODAY);
    expect(rows.map((r) => r.workout.id)).toEqual([a.id]);
  });
  it('drops workouts of clients not in the list', () => {
    expect(todayRows([wk({ clientId: 'gone' })], [client()], TODAY)).toEqual([]);
  });
  it('sorts by last name, then workout name', () => {
    const clients = [client({ id: 'a', lastName: 'Zed' }), client({ id: 'b', lastName: 'Adams' })];
    const ws = [
      wk({ clientId: 'a', name: 'Legs' }),
      wk({ clientId: 'b', name: 'Push' }),
      wk({ clientId: 'b', name: 'Pull' }),
    ];
    expect(todayRows(ws, clients, TODAY).map((r) => `${r.client.id}:${r.workout.name}`)).toEqual([
      'b:Pull',
      'b:Push',
      'a:Legs',
    ]);
  });
  it('ignores the real clock', () => {
    vi.useFakeTimers();
    vi.setSystemTime('2026-11-06T03:00:00Z');
    expect(todayRows([wk({ scheduledOn: '2026-11-05' })], [client()], '2026-11-05')).toHaveLength(1);
  });
});

describe('weekProgress', () => {
  it('covers Monday to Sunday of the week only', () => {
    const ws = ['2026-11-01', '2026-11-02', '2026-11-08', '2026-11-09'].map((d) => wk({ scheduledOn: d }));
    expect(weekProgress(ws, TODAY)).toEqual({ done: 0, planned: 2 });
  });
  it('counts done workouts', () => {
    const ws = [wk({ logs: [log()] }), wk({ logs: [log({ status: 'discarded' })] }), wk()];
    expect(weekProgress(ws, TODAY)).toEqual({ done: 1, planned: 3 });
  });
  it('is zero with nothing planned', () => {
    expect(weekProgress([], TODAY)).toEqual({ done: 0, planned: 0 });
  });
  it('counts a workout swapped for one the client did as done, not a swap only chosen', () => {
    const ws = [wk({ swap: { name: 'Upper B', logId: 'swap-log' } }), wk({ swap: { name: 'Upper B', logId: null } })];
    expect(weekProgress(ws, TODAY)).toEqual({ done: 1, planned: 2 });
  });
});

describe('endingPrograms', () => {
  it('includes an assignment ending today', () => {
    expect(endingPrograms([asg({ endDate: TODAY })], TODAY)).toMatchObject([{ clientId: 'c1', daysLeft: 0 }]);
  });
  it('includes today+7 only', () => {
    const a7 = asg({ endDate: '2026-11-12' });
    const out = endingPrograms([a7, asg({ endDate: '2026-11-13' }), asg({ endDate: '2026-11-04' })], TODAY);
    expect(out).toEqual([{ clientId: 'c1', assignmentId: a7.id, daysLeft: 7 }]);
  });
  it('excludes cancelled assignments', () => {
    expect(endingPrograms([asg({ cancelledOn: '2026-11-01' })], TODAY)).toEqual([]);
  });
  it('excludes when a follow-up assignment starts later', () => {
    const ending = asg({ endDate: '2026-11-10' });
    const next = asg({ startDate: '2026-11-11', endDate: '2026-12-10' });
    expect(endingPrograms([ending, next], TODAY)).toEqual([]);
  });
  it('is not suppressed by a cancelled follow-up', () => {
    const ending = asg({ endDate: '2026-11-10' });
    const next = asg({ startDate: '2026-11-11', endDate: '2026-12-10', cancelledOn: '2026-11-02' });
    expect(endingPrograms([ending, next], TODAY)).toEqual([
      { clientId: 'c1', assignmentId: ending.id, daysLeft: 5 },
    ]);
  });
  it('is not suppressed by a follow-up starting on the same day it ends', () => {
    const ending = asg({ endDate: '2026-11-10' });
    const next = asg({ startDate: '2026-11-10', endDate: '2026-12-10' });
    expect(endingPrograms([ending, next], TODAY).map((e) => e.assignmentId)).toEqual([ending.id]);
  });
  it('sorts by days left', () => {
    const a = asg({ clientId: 'a', endDate: '2026-11-09' });
    const b = asg({ clientId: 'b', endDate: '2026-11-06' });
    expect(endingPrograms([a, b], TODAY).map((e) => e.clientId)).toEqual(['b', 'a']);
  });
});

describe('workoutSwap', () => {
  const chosen = { name: 'Upper B', logId: null };
  const swappedDone = { name: 'Upper B', logId: 'swap-log' };
  it('is the swap of a workout not started (chosen or done instead)', () => {
    expect(workoutSwap(wk({ swap: chosen }))).toEqual(chosen);
    expect(workoutSwap(wk({ swap: swappedDone }))).toEqual(swappedDone);
  });
  it('is null without a swap', () => {
    expect(workoutSwap(wk())).toBeNull();
    expect(workoutSwap(wk({ swap: null }))).toBeNull();
  });
  it("the planned workout's own log wins, done or in progress", () => {
    expect(workoutSwap(wk({ swap: swappedDone, logs: [log()] }))).toBeNull();
    expect(workoutSwap(wk({ swap: chosen, logs: [log({ status: 'in_progress', finishedAt: null })] }))).toBeNull();
  });
  it('a discarded log of its own does not hide the swap', () => {
    expect(workoutSwap(wk({ swap: chosen, logs: [log({ status: 'discarded' })] }))).toEqual(chosen);
  });
});

describe('isDealtWith', () => {
  it('done, or swapped for a workout the client did', () => {
    expect(isDealtWith(wk({ logs: [log()] }))).toBe(true);
    expect(isDealtWith(wk({ swap: { name: 'Upper B', logId: 'swap-log' } }))).toBe(true);
  });
  it('not when the swap is not done yet, or nothing was logged', () => {
    expect(isDealtWith(wk({ swap: { name: 'Upper B', logId: null } }))).toBe(false);
    expect(isDealtWith(wk())).toBe(false);
  });
});

describe('plannedWorkoutSwaps', () => {
  const done = (p: Partial<{ logId: string; replacesWorkoutId: string; name: string; own: boolean; finishedAt: string }> = {}) => ({
    logId: 'l1',
    replacesWorkoutId: 'w-a',
    name: 'Upper B',
    own: false,
    finishedAt: '2026-11-05T10:00:00Z',
    ...p,
  });
  it('a swap chosen but not done yet', () => {
    expect(plannedWorkoutSwaps([], [{ workoutId: 'w-a', name: 'Upper B' }])).toEqual(new Map([['w-a', { name: 'Upper B', logId: null }]]));
  });
  it('a log done instead wins over the stored choice', () => {
    const m = plannedWorkoutSwaps([done({ name: 'Lower A' })], [{ workoutId: 'w-a', name: 'Upper B' }]);
    expect(m.get('w-a')).toEqual({ name: 'Lower A', logId: 'l1' });
  });
  it('the newest log done instead wins; built their own is marked', () => {
    const m = plannedWorkoutSwaps(
      [done({ logId: 'old', finishedAt: '2026-11-05T08:00:00Z' }), done({ logId: 'new', name: 'Hotel gym', own: true, finishedAt: '2026-11-05T18:00:00Z' })],
      [],
    );
    expect(m.get('w-a')).toEqual({ name: 'Hotel gym', logId: 'new', own: true });
  });
  it('nothing swapped: empty', () => {
    expect(plannedWorkoutSwaps([], []).size).toBe(0);
  });
});

describe('doneSwapLogs', () => {
  const row = (p: Partial<{ id: string; name: string; finished_at: string | null; replaces_workout_id: string | null; swap_kind: string | null }> = {}) => ({
    id: 'l1',
    name: 'Upper B',
    finished_at: '2026-11-05T10:00:00Z',
    replaces_workout_id: 'w-a',
    swap_kind: 'past',
    ...p,
  });
  it('keeps finished logs done instead of a planned workout', () => {
    expect(doneSwapLogs([row(), row({ id: 'l2', name: 'Hotel gym', swap_kind: 'own' })])).toEqual([
      { logId: 'l1', replacesWorkoutId: 'w-a', name: 'Upper B', own: false, finishedAt: '2026-11-05T10:00:00Z' },
      { logId: 'l2', replacesWorkoutId: 'w-a', name: 'Hotel gym', own: true, finishedAt: '2026-11-05T10:00:00Z' },
    ]);
  });
  it('drops logs that are not swaps, unfinished ones and unknown kinds', () => {
    expect(doneSwapLogs([row({ replaces_workout_id: null, swap_kind: null }), row({ finished_at: null }), row({ swap_kind: 'other' })])).toEqual([]);
  });
});

describe('withDoneSwaps / swapLogIdsOnPlan', () => {
  const swapLog = (logId: string, replacesWorkoutId: string) => ({ logId, replacesWorkoutId, name: 'Upper B', own: false, finishedAt: '2026-11-05T10:00:00Z' });
  it('attaches the swap done instead of each planned workout, so it counts as done', () => {
    const a = wk({ id: 'w-a' });
    const b = wk({ id: 'w-b' });
    const out = withDoneSwaps([a, b], [swapLog('l1', 'w-a')]);
    expect(out[0]?.swap).toEqual({ name: 'Upper B', logId: 'l1' });
    expect(out[1]?.swap).toBeUndefined();
    expect(isDealtWith(out[0]!)).toBe(true);
    expect(a.swap).toBeUndefined();
  });
  it('the swap logs standing in for a loaded planned workout (never a workout the client added)', () => {
    expect(swapLogIdsOnPlan([wk({ id: 'w-a' })], [swapLog('l1', 'w-a'), swapLog('l2', 'w-gone')])).toEqual(new Set(['l1']));
  });
});
