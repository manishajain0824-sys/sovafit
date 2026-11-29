import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));

import { PLAN_REUSE_MS, parseCachedToday, planToReuse, serializeToday, todayMainKey, type CachedTodayData } from './today-cache';

const DAY = '2026-11-29';
const w = { id: 'w1', name: 'Legs', scheduledOn: DAY, exerciseCount: 5, programName: 'Block A', programDay: { week: 1, day: 2 } };
const log = { id: 'l1', workoutId: 'w1', scheduledOn: DAY, status: 'completed', name: 'Legs', startedAt: 'a', finishedAt: 'b', lastActivityAt: 'b' };
const data: CachedTodayData = { kind: 'today', workouts: [w], next: null, logs: [log as never] };

describe('Today’s saved list (build 18: drawn at launch, then refreshed)', () => {
  it('round-trips today’s list and the first-time welcome', () => {
    expect(parseCachedToday(serializeToday(DAY, data), DAY)).toEqual(data);
    const first: CachedTodayData = { kind: 'first-time', coachName: 'Luca' };
    expect(parseCachedToday(serializeToday(DAY, first), DAY)).toEqual(first);
  });

  it('is saved per user under the Today prefix (forgotten on Sign out)', () => {
    expect(todayMainKey('u1')).toBe('caltracker.today.main.u1');
  });

  it('only today’s copy is shown: another day’s is none', () => {
    expect(parseCachedToday(serializeToday('2026-11-28', data), DAY)).toBeNull();
  });

  it('nothing saved, unreadable or another shape counts as none, never a crash', () => {
    expect(parseCachedToday(null, DAY)).toBeNull();
    expect(parseCachedToday('not json', DAY)).toBeNull();
    expect(parseCachedToday('null', DAY)).toBeNull();
    expect(parseCachedToday(JSON.stringify({ v: 2, date: DAY, data }), DAY)).toBeNull();
    expect(parseCachedToday(JSON.stringify({ v: 1, date: DAY, data: { kind: 'later-kind' } }), DAY)).toBeNull();
    expect(parseCachedToday(JSON.stringify({ v: 1, date: DAY, data: { kind: 'today', workouts: 'x' } }), DAY)).toBeNull();
  });

  it('a workout it can’t read drops the whole copy (never a wrong day); a bad log is dropped alone', () => {
    const badWorkout = { ...data, workouts: [w, { id: 3 }] };
    expect(parseCachedToday(JSON.stringify({ v: 1, date: DAY, data: badWorkout }), DAY)).toBeNull();
    const badLog = { ...data, logs: [log, { id: 'x', status: 'someday' }] };
    expect(parseCachedToday(JSON.stringify({ v: 1, date: DAY, data: badLog }), DAY)).toEqual(data);
  });

  it('fills safe defaults for missing optional fields', () => {
    const bare = { kind: 'today', workouts: [{ id: 'w1', name: 'Legs', scheduledOn: DAY }], next: { id: 'n', name: 'Next', scheduledOn: '2026-11-30' } };
    expect(parseCachedToday(JSON.stringify({ v: 1, date: DAY, data: bare }), DAY)).toEqual({
      kind: 'today',
      workouts: [{ id: 'w1', name: 'Legs', scheduledOn: DAY, exerciseCount: 0, programName: null, programDay: null }],
      next: { id: 'n', name: 'Next', scheduledOn: '2026-11-30', exerciseCount: 0, programName: null, programDay: null },
      logs: [],
    });
  });
});

describe('planToReuse: Start uses the plan Today has just read', () => {
  const fresh = { at: 1_000_000, plans: { w1: 'plan-1' } };

  it('within a short while of the read', () => {
    expect(planToReuse(fresh, 'w1', 1_000_000 + 5_000)).toBe('plan-1');
    expect(planToReuse(fresh, 'w1', 1_000_000 + PLAN_REUSE_MS)).toBe('plan-1');
  });

  it('not when older (read again), not for another workout, not before any online read', () => {
    expect(planToReuse(fresh, 'w1', 1_000_000 + PLAN_REUSE_MS + 1)).toBeNull();
    expect(planToReuse(fresh, 'w2', 1_000_001)).toBeNull();
    expect(planToReuse(null, 'w1', 1_000_001)).toBeNull();
  });

  it('not when the phone clock went backwards', () => {
    expect(planToReuse(fresh, 'w1', 999_000)).toBeNull();
  });
});
