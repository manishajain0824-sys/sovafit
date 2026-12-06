// fetchExtraLogs' query, pinned: which rows it asks for and the window of days (review of #99, item 5).
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data: unknown[]; error: { message: string } | null };
const { calls, answer } = vi.hoisted(() => {
  const first: Answer = { data: [], error: null };
  return { calls: [] as Array<[string, ...unknown[]]>, answer: first };
});
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('./me', () => ({ requireMyId: () => Promise.resolve('u1') }));
vi.mock('./access', () => ({ isPausedRefusal: () => false, reportPausedRefusal: () => undefined }));
vi.mock('./supabase', () => {
  const chain = (table: string) => {
    calls.push(['from', table]);
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'is', 'in', 'or', 'neq', 'gte', 'lte', 'lt']) {
      q[m] = (...args: unknown[]) => {
        calls.push([m, ...args]);
        return q;
      };
    }
    q.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(answer).then(ok, bad);
    return q;
  };
  return { supabase: { from: chain } };
});

import { fetchExtraLogs } from './log-api';

beforeEach(() => {
  calls.length = 0;
  answer.data = [];
  answer.error = null;
});

describe('fetchExtraLogs', () => {
  it('asks for the client’s own logs with no planned workout and no swap, going or finished, a day either side', async () => {
    await fetchExtraLogs('2026-11-30', '2026-12-06');
    expect(calls).toEqual([
      ['from', 'workout_logs'],
      ['select', 'id, name, status, started_at, finished_at, last_activity_at, logged_by'],
      ['eq', 'client_id', 'u1'],
      ['is', 'workout_id', null],
      ['is', 'replaces_workout_id', null],
      ['in', 'status', ['in_progress', 'completed']],
      // From the day before `from` (UTC+14 starts its day then) to the end of the day after `to` (UTC−12 ends it then).
      [
        'or',
        'and(finished_at.gte.2026-11-29,finished_at.lt.2026-12-08),and(finished_at.is.null,started_at.gte.2026-11-29,started_at.lt.2026-12-08)',
      ],
    ]);
  });

  it('keeps only the rows on the phone’s own days, and throws a refusal', async () => {
    const at = (iso: string) => ({ id: iso, name: 'Run', status: 'completed', started_at: iso, finished_at: iso, last_activity_at: iso, logged_by: 'u1' });
    // Noon UTC is the same calendar day in every zone from UTC−11 to UTC+11.
    answer.data = [at('2026-11-29T12:00:00Z'), at('2026-11-30T12:00:00Z'), at('2026-12-01T12:00:00Z')];
    await expect(fetchExtraLogs('2026-11-30', '2026-11-30')).resolves.toMatchObject([{ id: '2026-11-30T12:00:00Z', loggedBy: 'u1' }]);
    answer.error = { message: 'boom' };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(fetchExtraLogs('2026-11-30', '2026-11-30')).rejects.toThrow('extra logs: boom');
  });
});
