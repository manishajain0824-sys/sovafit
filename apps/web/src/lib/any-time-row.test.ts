import { describe, expect, it } from 'vitest';
import { anyTimeRow } from './any-time-row';
import type { AnyTimeEntry } from './any-time-data';

const base: AnyTimeEntry = { id: 'a', name: 'Hip and core', createdAt: '2026-12-18T09:00:00Z', sourceWorkoutId: null, exercises: 4, sessions: [], live: null, planned: [], copyLogs: [] };
const today = '2026-12-24';

describe('anyTimeRow', () => {
  it('not started: exercises, when shared, Not started', () => {
    expect(anyTimeRow(base, today, 'UTC').meta).toBe('4 exercises · Shared 18 Dec · Not started');
  });
  it('one exercise is singular', () => {
    expect(anyTimeRow({ ...base, exercises: 1 }, today, 'UTC').meta).toBe('1 exercise · Shared 18 Dec · Not started');
  });
  it('done: the shared status words without the tick', () => {
    const e = { ...base, sessions: [{ id: 's', anyTimeWorkoutId: 'a', workoutId: null, status: 'completed' as const, startedAt: '2026-12-24T10:00:00Z', finishedAt: '2026-12-24T10:24:00Z' }] };
    const row = anyTimeRow(e, today, 'UTC');
    expect(row.meta).toBe('4 exercises · Done 1 time · Last: today');
    expect(row.times).toBe(1);
    expect(row.live).toBe(false);
  });
  it('in progress: started time and day, and the live flag', () => {
    const e = { ...base, live: { id: 'l', mine: false }, sessions: [{ id: 'l', anyTimeWorkoutId: 'a', workoutId: null, status: 'in_progress' as const, startedAt: '2026-12-24T09:20:00Z', finishedAt: null }] };
    const row = anyTimeRow(e, today, 'UTC');
    expect(row.meta).toBe('4 exercises · Started 9:20 today');
    expect(row.live).toBe(true);
  });
  it('in progress: the hour after midnight keeps its 0, and a two-digit hour stays whole', () => {
    const at = (startedAt: string) => anyTimeRow({ ...base, live: { id: 'l', mine: false }, sessions: [{ id: 'l', anyTimeWorkoutId: 'a', workoutId: null, status: 'in_progress' as const, startedAt, finishedAt: null }] }, today, 'UTC').meta;
    expect(at('2026-12-24T00:02:00Z')).toBe('4 exercises · Started 0:02 today');
    expect(at('2026-12-24T10:05:00Z')).toBe('4 exercises · Started 10:05 today');
  });
  it('a copy planned from today on is "Also planned for"; a past or done one is not', () => {
    const planned = [{ id: 'c1', scheduledOn: '2026-12-25', fromAnyTimeId: 'a' }];
    expect(anyTimeRow({ ...base, planned }, today, 'UTC')).toMatchObject({ meta: '4 exercises · Shared 18 Dec · Not started', also: 'Also planned for Fri 25 Dec' });
    expect(anyTimeRow({ ...base, planned, copyLogs: [{ workoutId: 'c1', status: 'completed' }] }, today, 'UTC').also).toBeNull();
    expect(anyTimeRow({ ...base, planned: [{ id: 'c0', scheduledOn: '2026-12-23', fromAnyTimeId: 'a' }] }, today, 'UTC').also).toBeNull();
  });
});
