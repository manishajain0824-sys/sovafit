import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { loadHomeData, readAll } from './coach-home';

/** A fake paged query over `total` rows whose server caps each page at `cap` rows. */
function pager(total: number, cap: number) {
  const calls: Array<[number, number]> = [];
  const page = (from: number, to: number) => {
    calls.push([from, to]);
    const end = Math.min(total, to + 1, from + cap);
    return Promise.resolve({ data: Array.from({ length: Math.max(0, end - from) }, (_, i) => from + i), error: null });
  };
  return { page, calls };
}

describe('readAll', () => {
  it('keeps reading past a short page when the server cap is below the page size', async () => {
    const { page } = pager(2500, 300);
    const rows = await readAll(page, 'rows');
    expect(rows).toHaveLength(2500);
    expect(rows.at(-1)).toBe(2499);
    expect(new Set(rows).size).toBe(2500);
  });

  it('reads full pages and stops at the first empty page', async () => {
    const { page, calls } = pager(2000, 1000);
    expect(await readAll(page, 'rows')).toHaveLength(2000);
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it('returns nothing for an empty table, and null data counts as empty', async () => {
    expect(await readAll(pager(0, 1000).page, 'rows')).toEqual([]);
    expect(await readAll(() => Promise.resolve({ data: null, error: null }), 'rows')).toEqual([]);
  });

  it('drops rows read again when a row is added between two page reads', async () => {
    // Rows sorted by id; another client schedules "a0" after the first page is read, so the second page (offset 3)
    // starts with "c", which the first page already had. Without the key, Home showed that workout twice.
    const table = ['a', 'b', 'c'];
    const page = (from: number, to: number) => {
      const data = table.slice(from, to + 1).map((id) => ({ id }));
      if (from === 0) table.splice(1, 0, 'a0');
      return Promise.resolve({ data, error: null });
    };
    expect((await readAll(page, 'workouts', (r) => r.id)).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('stops after the first page when its count says every row is there (no trip for an empty page)', async () => {
    const asked: Array<[number, boolean]> = [];
    const page = (from: number, _to: number, withCount: boolean) => {
      asked.push([from, withCount]);
      return Promise.resolve({ data: from === 0 ? [1, 2, 3] : [], error: null, count: withCount ? 3 : null });
    };
    expect(await readAll(page, 'rows')).toEqual([1, 2, 3]);
    expect(asked).toEqual([[0, true]]);
  });

  it('with more rows than the first answer, reads on to an empty page, asking for a count on the first page only', async () => {
    const { page: base } = pager(2500, 1000);
    const asked: boolean[] = [];
    const page = async (from: number, to: number, withCount: boolean) => {
      asked.push(withCount);
      return { ...(await base(from, to)), count: withCount ? 2500 : null };
    };
    expect(await readAll(page, 'rows')).toHaveLength(2500);
    expect(asked).toEqual([true, false, false, false]);
  });

  it('a count below the cap still reads on when the server cut the first page short', async () => {
    const { page: base, calls } = pager(450, 100);
    const page = async (from: number, to: number, withCount: boolean) => ({ ...(await base(from, to)), count: withCount ? 450 : null });
    expect(await readAll(page, 'rows')).toHaveLength(450);
    expect(calls.length).toBe(6);
  });

  it('throws with what it was loading', async () => {
    await expect(readAll(() => Promise.resolve({ data: null, error: { message: 'boom' } }), 'workouts')).rejects.toThrow('Could not load workouts: boom');
  });
});

/**
 * A fake Supabase where every query answers one round after it is sent (a round = one trip to the database), and
 * which records the round each table was first asked for. Paged tables have one row on their first page.
 */
function roundsDb() {
  let round = 0;
  const sentIn: Record<string, number> = {};
  const sentCount: Record<string, number> = {};
  const rows: Record<string, unknown[]> = {
    workspace_members: [{ user_id: 'c1', created_at: '2026-11-01T00:00:00Z' }],
    workouts: [{ id: 'w1', client_id: 'c1', name: 'Legs', scheduled_on: '2026-11-11', assignment_id: null, workout_logs: [] }],
    workout_logs: [{ client_id: 'c1', finished_at: '2026-11-10T10:00:00Z', name: 'Legs' }],
    program_assignments: [],
    awards: [],
    profiles: [{ id: 'c1', first_name: 'Cleo', last_name: 'C' }],
  };
  const answer = (table: string, data: unknown[], count: number | null = null) => {
    const sent = round;
    sentIn[table] ??= sent;
    sentCount[table] = (sentCount[table] ?? 0) + 1;
    return new Promise((resolve) =>
      setTimeout(() => {
        round = Math.max(round, sent + 1);
        resolve({ data, error: null, count });
      }, 0),
    );
  };
  const from = (table: string) => {
    let range: [number, number] | null = null;
    let counted = false;
    const q: Record<string, unknown> = {};
    for (const m of ['eq', 'in', 'gte', 'lte', 'order']) q[m] = () => q;
    q.select = (_columns: string, options?: { count?: string }) => ((counted = options?.count === 'exact'), q);
    q.range = (a: number, b: number) => ((range = [a, b]), q);
    q.then = (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) =>
      answer(table, range && range[0] > 0 ? [] : (rows[table] ?? []), counted ? (rows[table] ?? []).length : null).then(ok, fail);
    return q;
  };
  const rpc = () => answer('rpc', []);
  return { db: { from, rpc } as unknown as SupabaseClient<Database>, sentIn, sentCount };
}

describe('loadHomeData', () => {
  // The fixtures are dated around 11 Nov 2026 and the loader's windows count back from the real clock, so pin the date.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-11T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('asks for client names as soon as the client list is back, not after every paged read', async () => {
    const { db, sentIn } = roundsDb();
    const data = await loadHomeData(db, 'ws', '2026-11-11');
    expect(data.clients[0]).toMatchObject({ id: 'c1', firstName: 'Cleo', lastWorkoutName: 'Legs' });
    // Round 0: the first queries. Round 1: names (the paged reads' first answers held every row, by their count).
    expect(sentIn.profiles).toBe(1);
  });

  it('reads the client list once (each await of a Supabase query sends it again)', async () => {
    const { db, sentCount } = roundsDb();
    await loadHomeData(db, 'ws', '2026-11-11');
    expect(sentCount.workspace_members).toBe(1);
    expect(sentCount.profiles).toBe(1);
    // One request per paged read: each first answer's count says it already holds every row.
    expect(sentCount.workouts).toBe(1);
    expect(sentCount.workout_logs).toBe(1);
  });
});
