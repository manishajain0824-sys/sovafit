import { describe, expect, it } from 'vitest';
import type { TodayRow, WorkoutStatus } from '@caltracker/shared';
import { todayAction, todayMenu, todayPill } from './home-actions';
import { liveLogByClient, minutesSince, trainingNow, type LiveLog } from './home-live';

const COACH = 'coach';
const row = (status: WorkoutStatus): TodayRow => ({
  workout: { id: 'w1', clientId: 'c1', name: 'Leg day', scheduledOn: '2026-11-07', logs: [] },
  client: { id: 'c1', firstName: 'Ana', lastName: 'Ruiz', joinedOn: '2026-10-01', lastFinishedOn: null },
  status,
});

describe('todayAction', () => {
  it('offers exactly one action per state', () => {
    expect(todayAction(row({ kind: 'not_started' }), COACH)).toEqual({ label: 'Log session', href: '/clients/c1/log/w1', style: 'filled' });
    expect(todayAction(row({ kind: 'training', logId: 'l1', loggedBy: 'c1' }), COACH)).toEqual({ label: 'Watch', href: '/clients/c1/logs/l1', style: 'outlined' });
    expect(todayAction(row({ kind: 'training', logId: 'l1', loggedBy: COACH }), COACH)).toEqual({ label: 'Continue', href: '/clients/c1/log/w1', style: 'filled' });
    expect(todayAction(row({ kind: 'done', logId: 'l1', durationS: 3000 }), COACH)).toEqual({ label: 'View', href: '/clients/c1/logs/l1', style: 'light' });
  });

  it('offers Watch live, not Log session, when the client already has another workout in progress', () => {
    // Log session would open a page that refuses to start ("They need to finish it first").
    const theirs = { id: 'l9', loggedBy: 'c1', workoutId: 'w9' };
    expect(todayAction(row({ kind: 'not_started' }), COACH, theirs)).toEqual({ label: 'Watch live', href: '/clients/c1/logs/l9', style: 'outlined' });
    // The row's own live or finished log still wins.
    expect(todayAction(row({ kind: 'done', logId: 'l1', durationS: 60 }), COACH, theirs).label).toBe('View');
  });

  it('offers Continue (the logger) when that other workout is the coach\'s own session in progress', () => {
    expect(todayAction(row({ kind: 'not_started' }), COACH, { id: 'l9', loggedBy: COACH, workoutId: 'w9' })).toEqual({
      label: 'Continue',
      href: '/clients/c1/log/w9',
      style: 'filled',
    });
    // Another coach's session (or one with no workout to open the logger on) is watched instead.
    expect(todayAction(row({ kind: 'not_started' }), COACH, { id: 'l9', loggedBy: 'coach2', workoutId: 'w9' }).label).toBe('Watch live');
    expect(todayAction(row({ kind: 'not_started' }), COACH, { id: 'l9', loggedBy: COACH, workoutId: null }).label).toBe('Watch live');
  });

  it('treats a log with no logger (an old row) as the client training: Watch', () => {
    expect(todayAction(row({ kind: 'training', logId: 'l1', loggedBy: null }), COACH).label).toBe('Watch');
  });
});

describe('todayPill', () => {
  it('names the state', () => {
    expect(todayPill(row({ kind: 'not_started' }), COACH)).toEqual({ label: 'Not started', tone: 'idle' });
    expect(todayPill(row({ kind: 'training', logId: 'l1', loggedBy: 'c1' }), COACH)).toEqual({ label: '● Live', tone: 'live' });
    expect(todayPill(row({ kind: 'training', logId: 'l1', loggedBy: COACH }), COACH).label).toBe('● You’re logging');
    expect(todayPill(row({ kind: 'done', logId: 'l1', durationS: 60 }), COACH)).toEqual({ label: '✓ Done', tone: 'done' });
  });
});

describe('todayMenu', () => {
  it('holds Message, Assign and Open client', () => {
    expect(todayMenu('c1')).toEqual([
      { label: 'Message', href: '/messages/c1' },
      { label: 'Assign', href: '/clients/c1/training' },
      { label: 'Open client', href: '/clients/c1' },
    ]);
  });
});

describe('liveLogByClient', () => {
  const log = (id: string, clientId: string, startedAt: string): LiveLog => ({
    id, clientId, name: 'W', startedAt, lastActivityAt: startedAt, done: 0, total: 1, totalText: '1', loggedBy: clientId, workoutId: `w-${id}`,
  });

  it('maps each client to their latest-started workout in progress, idle or not', () => {
    const map = liveLogByClient([
      log('a', 'c1', '2026-11-07T08:00:00Z'),
      log('b', 'c1', '2026-11-07T09:00:00Z'),
      log('c', 'c2', '2026-11-01T09:00:00Z'),
    ]);
    expect(map.get('c1')).toEqual({ id: 'b', loggedBy: 'c1', workoutId: 'w-b' });
    expect(map.get('c2')?.id).toBe('c');
    expect(map.get('c3')).toBeUndefined();
  });
});

describe('trainingNow', () => {
  const NOW = Date.parse('2026-11-07T10:00:00Z');
  const log = (id: string, clientId: string, startedMinAgo: number, idleMinAgo = 0): LiveLog => ({
    id,
    clientId,
    name: 'W',
    startedAt: new Date(NOW - startedMinAgo * 60_000).toISOString(),
    lastActivityAt: new Date(NOW - idleMinAgo * 60_000).toISOString(),
    done: 1,
    total: 4,
    totalText: '4',
    loggedBy: clientId,
    workoutId: null,
  });

  it('keeps current clients, one card each (latest start), earliest first, and drops long-idle ones', () => {
    const cards = trainingNow(
      [log('a', 'c1', 30), log('b', 'c2', 50), log('old', 'c1', 600, 400), log('gone', 'past', 10), log('stale', 'c3', 300, 200)],
      new Set(['c1', 'c2', 'c3']),
      NOW,
    );
    expect(cards.map((c) => c.id)).toEqual(['b', 'a']);
  });

  it('counts whole minutes since the start', () => {
    expect(minutesSince(new Date(NOW - 32.9 * 60_000).toISOString(), NOW)).toBe(32);
    expect(minutesSince(new Date(NOW + 60_000).toISOString(), NOW)).toBe(0);
  });
});

describe('a swapped workout (Swap today\'s workout)', () => {
  const swapped = (logId: string | null): TodayRow => ({ ...row({ kind: 'not_started' }), workout: { ...row({ kind: 'not_started' }).workout, swap: { name: 'Upper B', logId } } });
  it('done instead: View the log of the workout done, pill "Swapped · done"', () => {
    expect(todayAction(swapped('l7'), COACH)).toEqual({ label: 'View', href: '/clients/c1/logs/l7', style: 'light' });
    expect(todayPill(swapped('l7'), COACH)).toEqual({ label: 'Swapped · done', tone: 'done' });
  });
  it('not done yet: Log session stays, pill "Swapped · not done yet"', () => {
    expect(todayAction(swapped(null), COACH).label).toBe('Log session');
    expect(todayPill(swapped(null), COACH)).toEqual({ label: 'Swapped · not done yet', tone: 'info' });
  });
  it('the client training something else right now still wins', () => {
    expect(todayAction(swapped('l7'), COACH, { id: 'l9', loggedBy: 'c1', workoutId: null }).label).toBe('Watch live');
  });
  it("the planned workout's own log wins over the swap", () => {
    const own: TodayRow = { ...swapped('l7'), status: { kind: 'done', logId: 'l1', durationS: 60 } };
    own.workout.logs = [{ id: 'l1', status: 'completed', startedAt: '2026-11-07T10:00:00Z', finishedAt: '2026-11-07T10:01:00Z', lastActivityAt: '2026-11-07T10:01:00Z' }];
    expect(todayAction(own, COACH).href).toBe('/clients/c1/logs/l1');
    expect(todayPill(own, COACH).label).toBe('✓ Done');
  });
});
