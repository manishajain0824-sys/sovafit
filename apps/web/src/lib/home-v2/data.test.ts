import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { COUNT_CHUNK, loadExerciseCounts, saveHomePrefs } from './data';
import { DEFAULT_LAYOUT } from './layout';

type Block = { id: string; workout_id: string; workout_exercises: { count: number }[] };

/** A fake workout_blocks table that serves `in` + `range` like PostgREST with a 1000-row cap, recording each request. */
function fakeBlocks(rows: Block[]) {
  const calls: { ids: number; from: number; to: number }[] = [];
  const client = {
    from: () => {
      let ids: string[] = [];
      const q = {
        select: () => q,
        in: (_c: string, v: string[]) => {
          ids = v;
          return q;
        },
        order: () => q,
        range: (from: number, to: number) => {
          calls.push({ ids: ids.length, from, to });
          const match = rows.filter((r) => ids.includes(r.workout_id)).sort((a, b) => a.id.localeCompare(b.id));
          return Promise.resolve({ data: match.slice(from, Math.min(to + 1, from + 1000)), error: null, count: match.length });
        },
      };
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, calls };
}

describe('loadExerciseCounts', () => {
  it('reads every page and every chunk: no count comes up short past PostgREST’s 1000 rows', async () => {
    // 250 workouts with 6 blocks of 2 exercises each = 1500 block rows (over one page), ids in 3 chunks.
    const ids = Array.from({ length: 250 }, (_, i) => `w${String(i).padStart(3, '0')}`);
    const rows: Block[] = ids.flatMap((w) => Array.from({ length: 6 }, (_, b) => ({ id: `${w}-b${b}`, workout_id: w, workout_exercises: [{ count: 2 }] })));
    const { client, calls } = fakeBlocks(rows);
    const counts = await loadExerciseCounts(client, [...ids, ids[0]!]);
    expect(counts.size).toBe(250);
    expect([...counts.values()].every((n) => n === 12)).toBe(true);
    // At most COUNT_CHUNK ids per request.
    expect(Math.max(...calls.map((c) => c.ids))).toBe(COUNT_CHUNK);
    expect(calls.filter((c) => c.ids === COUNT_CHUNK).length).toBeGreaterThanOrEqual(2);
  });

  it('a chunk past one page is read page by page', async () => {
    const rows: Block[] = Array.from({ length: 1200 }, (_, i) => ({ id: `b${String(i).padStart(4, '0')}`, workout_id: 'big', workout_exercises: [{ count: 1 }] }));
    const { client, calls } = fakeBlocks(rows);
    const counts = await loadExerciseCounts(client, ['big']);
    expect(counts.get('big')).toBe(1200);
    expect(calls.length).toBeGreaterThan(1);
  });

  it('nothing to count: no request', async () => {
    const { client, calls } = fakeBlocks([]);
    expect((await loadExerciseCounts(client, [])).size).toBe(0);
    expect(calls).toEqual([]);
  });
});

describe('saveHomePrefs', () => {
  function fakeRpc() {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const client = {
      rpc: (fn: string, args: Record<string, unknown>) => {
        calls.push({ fn, args });
        return Promise.resolve({ data: null, error: null });
      },
    };
    return { client: client as unknown as SupabaseClient<Database>, calls };
  }

  it('saves the period choice with the layout: 30 days without dates', async () => {
    const { client, calls } = fakeRpc();
    await saveHomePrefs(client, 'ws', { ...DEFAULT_LAYOUT, hidden: ['pinned'], period: { kind: '30d' } });
    expect(calls).toEqual([
      {
        fn: 'save_coach_home_prefs',
        args: { p_workspace: 'ws', p_order: DEFAULT_LAYOUT.order, p_hidden: ['pinned'], p_collapsed: [], p_period: '30d' },
      },
    ]);
  });

  it('a custom period goes with its dates', async () => {
    const { client, calls } = fakeRpc();
    await saveHomePrefs(client, 'ws', { ...DEFAULT_LAYOUT, period: { kind: 'custom', from: '2026-11-01', to: '2026-11-30' } });
    expect(calls[0]?.args).toMatchObject({ p_period: 'custom', p_from: '2026-11-01', p_to: '2026-11-30' });
  });
});
