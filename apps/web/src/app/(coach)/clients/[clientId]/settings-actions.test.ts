import { beforeEach, describe, expect, it, vi } from 'vitest';

// The Settings tab's swap switch: the workspace always comes from the signed-in coach, never the browser. The row is
// updated, or added when there is none yet (no row = off). RLS refuses anything else (pgTAP:
// supabase/tests/workout_swap.test.sql).
type Call = { op: 'update' | 'insert'; payload: unknown; filters: [string, unknown][] };
const calls: Call[] = [];
type Answer = { data: unknown; error: { code: string; message: string } | null };
let updateAnswers: Answer[] = [];
let insertAnswer: Answer = { data: null, error: null };

const rpcCalls: [string, unknown][] = [];
let rpcAnswer: Answer = { data: null, error: null };

const supabase = {
  rpc: (fn: string, args: unknown) => {
    rpcCalls.push([fn, args]);
    return Promise.resolve(rpcAnswer);
  },
  from: (table: string) => {
    expect(table).toBe('client_settings');
    return {
      update: (payload: unknown) => {
        const call: Call = { op: 'update', payload, filters: [] };
        calls.push(call);
        const b = {
          eq: (col: string, v: unknown) => (call.filters.push([col, v]), b),
          select: () => Promise.resolve(updateAnswers.shift() ?? { data: [], error: null }),
        };
        return b;
      },
      insert: (payload: unknown) => {
        calls.push({ op: 'insert', payload, filters: [] });
        return { select: () => ({ single: () => Promise.resolve(insertAnswer) }) };
      },
    };
  },
};

vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws-1' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));

import { setClientWorkoutSwap, setWorkoutSwapForAll } from './settings-actions';

const CLIENT = '11111111-1111-4111-8111-111111111111';

describe('setClientWorkoutSwap', () => {
  beforeEach(() => {
    calls.length = 0;
    updateAnswers = [];
    insertAnswer = { data: { allow_workout_swap: true }, error: null };
  });

  it('updates the row in the coach’s own workspace when there is one', async () => {
    updateAnswers = [{ data: [{ allow_workout_swap: false }], error: null }];
    expect(await setClientWorkoutSwap(CLIENT, false)).toEqual({ ok: true, on: false });
    expect(calls).toEqual([
      { op: 'update', payload: { allow_workout_swap: false }, filters: [['workspace_id', 'ws-1'], ['user_id', CLIENT]] },
    ]);
  });

  it('adds the row when there is none yet', async () => {
    expect(await setClientWorkoutSwap(CLIENT, true)).toEqual({ ok: true, on: true });
    expect(calls.map((c) => c.op)).toEqual(['update', 'insert']);
    expect(calls[1]!.payload).toEqual({ workspace_id: 'ws-1', user_id: CLIENT, allow_workout_swap: true });
  });

  it('updates after all when another tab added it first', async () => {
    insertAnswer = { data: null, error: { code: '23505', message: 'duplicate' } };
    updateAnswers = [{ data: [], error: null }, { data: [{ allow_workout_swap: true }], error: null }];
    expect(await setClientWorkoutSwap(CLIENT, true)).toEqual({ ok: true, on: true });
    expect(calls.map((c) => c.op)).toEqual(['update', 'insert', 'update']);
  });

  it('refuses a bad id or value without touching the database', async () => {
    expect(await setClientWorkoutSwap('nope', true)).toEqual({ ok: false, code: 'request_invalid' });
    expect(await setClientWorkoutSwap(CLIENT, 'yes' as unknown as boolean)).toEqual({ ok: false, code: 'request_invalid' });
    expect(calls).toHaveLength(0);
  });

  it('says the client was removed when RLS refuses, else that the save failed', async () => {
    insertAnswer = { data: null, error: { code: '42501', message: 'denied' } };
    expect(await setClientWorkoutSwap(CLIENT, true)).toEqual({ ok: false, code: 'records_client_removed' });
    updateAnswers = [{ data: null, error: { code: '08006', message: 'down' } }];
    expect(await setClientWorkoutSwap(CLIENT, false)).toEqual({ ok: false, code: 'client_swap_save_failed' });
  });
});

describe('setWorkoutSwapForAll', () => {
  beforeEach(() => {
    rpcCalls.length = 0;
    rpcAnswer = { data: 24, error: null };
  });

  it('switches every client of the coach’s own workspace, and new clients when asked', async () => {
    expect(await setWorkoutSwapForAll(true, true)).toEqual({ ok: true, on: true, clients: 24 });
    expect(rpcCalls).toEqual([['set_workout_swap_for_all', { p_workspace: 'ws-1', p_on: true, p_new_clients: true }]]);
  });

  it('says so when the database refuses', async () => {
    rpcAnswer = { data: null, error: { code: '42501', message: 'no' } };
    expect(await setWorkoutSwapForAll(false, false)).toEqual({ ok: false, code: 'client_swap_save_failed' });
  });

  it('refuses anything but booleans from the browser', async () => {
    expect(await setWorkoutSwapForAll('yes' as unknown as boolean, false)).toEqual({ ok: false, code: 'request_invalid' });
    expect(rpcCalls).toEqual([]);
  });
});
