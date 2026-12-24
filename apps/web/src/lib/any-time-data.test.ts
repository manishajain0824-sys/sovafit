import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { loadAnyTime, toAnyTimeItems } from './any-time-data';

const item = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `W ${id}`,
  created_at: '2026-12-24T09:00:00Z',
  source_workout_id: null,
  workout_blocks: [{ workout_exercises: [{ id: 'e1' }, { id: 'e2' }] }, { workout_exercises: [{ id: 'e3' }] }],
  ...over,
});
const log = (id: string, itemId: string, over: Record<string, unknown> = {}) => ({
  id,
  any_time_workout_id: itemId,
  workout_id: null,
  status: 'completed',
  started_at: '2026-12-24T10:00:00Z',
  finished_at: '2026-12-24T10:30:00Z',
  logged_by: 'client-1',
  ...over,
});

describe('toAnyTimeItems', () => {
  it('counts exercises across blocks and keeps the newest shared first', () => {
    const out = toAnyTimeItems({
      items: [item('a'), item('b', { created_at: '2026-12-25T09:00:00Z' })],
      sessions: [],
      copies: [],
      copyLogs: [],
      coachId: 'coach-1',
    });
    expect(out.map((i) => i.id)).toEqual(['b', 'a']);
    expect(out[0]!.exercises).toBe(3);
  });

  it('keeps only the item\'s own sessions, with the live one marked mine when the coach logs it', () => {
    const out = toAnyTimeItems({
      items: [item('a')],
      sessions: [log('l1', 'a'), log('l2', 'a', { status: 'in_progress', finished_at: null, logged_by: 'coach-1' }), log('l3', 'other')],
      copies: [],
      copyLogs: [],
      coachId: 'coach-1',
    });
    expect(out[0]!.sessions.map((s) => s.id)).toEqual(['l1', 'l2']);
    expect(out[0]!.live).toEqual({ id: 'l2', mine: true });
  });

  it('carries planned copies of the item and their logs', () => {
    const out = toAnyTimeItems({
      items: [item('a')],
      sessions: [],
      copies: [{ id: 'c1', scheduled_on: '2026-12-25', from_any_time_id: 'a' }, { id: 'c2', scheduled_on: '2026-12-26', from_any_time_id: 'zzz' }],
      copyLogs: [{ workout_id: 'c1', status: 'completed' }],
      coachId: 'coach-1',
    });
    expect(out[0]!.planned).toEqual([{ id: 'c1', scheduledOn: '2026-12-25', fromAnyTimeId: 'a' }]);
    expect(out[0]!.copyLogs).toEqual([{ workoutId: 'c1', status: 'completed' }]);
  });

  it('is empty with no items', () => {
    expect(toAnyTimeItems({ items: [], sessions: [], copies: [], copyLogs: [], coachId: 'c' })).toEqual([]);
  });
});

describe('loadAnyTime', () => {
  it('reads every session, past the 1000 rows one answer holds', async () => {
    const all = Array.from({ length: 2300 }, (_, n) => log(`l${n}`, 'a'));
    const ranges: number[] = [];
    const answer = (table: string, columns: string) => {
      let range: [number, number] = [0, 999];
      const rows = () => (table === 'workout_logs' ? all.slice(range[0], Math.min(range[1] + 1, range[0] + 1000)) : columns.includes('from_any_time_id') ? [] : [item('a')]);
      const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => ok({ data: rows(), error: null, count: all.length }) };
      for (const m of ['eq', 'in', 'is', 'order']) q[m] = () => q;
      q.range = (from: number, to: number) => (ranges.push(from), (range = [from, to]), q);
      return q;
    };
    const db = { from: (table: string) => ({ select: (columns: string) => answer(table, columns) }) } as unknown as SupabaseClient<Database>;
    const [entry] = await loadAnyTime(db, 'w', 'c', 'coach-1');
    expect(entry!.sessions).toHaveLength(2300);
    expect(ranges.slice(0, 3)).toEqual([0, 1000, 2000]);
  });
});
