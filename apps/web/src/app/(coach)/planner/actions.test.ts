import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for the Supabase client (as in programs/actions.test.ts): every query is recorded, `respond` answers.
type Call = { table: string; op: string; payload?: unknown; filters: Record<string, unknown>; rpc?: string };
type Result = { data?: unknown; count?: number; error?: { code?: string; message: string } | null };
const calls: Call[] = [];
let respond: (call: Call) => Result = () => ({ data: null, error: null });

function query(table: string): unknown {
  const call: Call = { table, op: 'select', filters: {} };
  const builder = {
    select: () => builder,
    insert: (payload: unknown) => ((call.op = 'insert'), (call.payload = payload), builder),
    update: (payload: unknown) => ((call.op = 'update'), (call.payload = payload), builder),
    delete: () => ((call.op = 'delete'), builder),
    eq: (col: string, v: unknown) => ((call.filters[col] = v), builder),
    is: (col: string, v: unknown) => ((call.filters[col] = v), builder),
    order: () => builder,
    limit: () => builder,
    maybeSingle: () => builder,
    single: () => builder,
    then: (ok: (r: Result) => unknown, fail: (e: unknown) => unknown) => {
      calls.push(call);
      return Promise.resolve({ data: null, error: null, ...respond(call) }).then(ok, fail);
    },
  };
  return builder;
}
const supabase = {
  from: query,
  rpc: (name: string, args: unknown) => {
    const call: Call = { table: '', op: 'rpc', rpc: name, payload: args, filters: {} };
    calls.push(call);
    return Promise.resolve({ data: null, error: null, ...respond(call) });
  },
};

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: WS }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));

import { addStraightBlock, emptyWorkout } from '@caltracker/shared';
import { saveOnlyThisProgram } from './actions';

const WS = '00000000-0000-4000-8000-000000000001';
const PROGRAM = '00000000-0000-4000-8000-000000000002';
const OTHER_PROGRAM = '00000000-0000-4000-8000-000000000005';
const SLOT_A = '00000000-0000-4000-8000-000000000003';
const SLOT_B = '00000000-0000-4000-8000-000000000006';
const SLOT_OTHER = '00000000-0000-4000-8000-000000000007';
const COPY = '00000000-0000-4000-8000-000000000009';

let n = 100;
const makeId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const doc = () => addStraightBlock(emptyWorkout(makeId, 'Upper A'), { id: makeId(), name: 'Bench Press', trackingType: 'weight_reps' }, makeId);

beforeEach(() => {
  calls.length = 0;
  respond = () => ({ data: null, error: null });
});

/** The program "Block 1", the workout called `name`, and the days that use it. */
function world(name: string, slots: { id: string; program_id: string }[], invites = 0, failMove?: string) {
  return (call: Call): Result => {
    if (call.table === 'programs') return { data: { name: 'Block 1' } };
    if (call.table === 'program_workouts') return { data: slots };
    if (call.table === 'workouts' && call.op === 'select') return { data: { name } };
    if (call.table === 'client_invite_plan_items') return { data: null, count: invites };
    if (call.table === 'workout_logs') return { data: [] };
    if (call.rpc === 'save_workout') return { data: COPY };
    if (call.rpc === 'set_program_slot_workout') {
      const p = call.payload as { p_slot_id: string; p_workout_id: string };
      return { data: !(p.p_slot_id === failMove && p.p_workout_id === COPY) };
    }
    return { data: null };
  };
}

describe('saveOnlyThisProgram ("Only this program")', () => {
  it('saves a copy named after the program and moves only this program’s days to it', async () => {
    const d = doc();
    respond = world('Upper A', [
      { id: SLOT_A, program_id: PROGRAM },
      { id: SLOT_B, program_id: PROGRAM },
      { id: SLOT_OTHER, program_id: OTHER_PROGRAM },
    ]);
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toEqual({ ok: true, id: COPY, name: 'Upper A (Block 1)', days: 2 });
    const saved = calls.find((c) => c.rpc === 'save_workout')!.payload as { p_workspace_id: string; p_doc: { id: string; name: string } };
    expect(saved.p_workspace_id).toBe(WS);
    expect(saved.p_doc.id).not.toBe(d.id);
    expect(saved.p_doc.name).toBe('Upper A (Block 1)');
    const moves = calls.filter((c) => c.rpc === 'set_program_slot_workout').map((c) => (c.payload as { p_slot_id: string }).p_slot_id);
    expect(moves).toEqual([SLOT_A, SLOT_B]);
    // Every table read is held to the coach's workspace.
    for (const c of calls.filter((x) => x.table !== '')) expect(c.filters.workspace_id).toBe(WS);
  });

  it('saves this program’s own copy in place the second time', async () => {
    const d = doc();
    respond = world('Upper A (Block 1)', [{ id: SLOT_A, program_id: PROGRAM }]);
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toEqual({ ok: true, id: COPY, name: 'Upper A (Block 1)', days: 1 });
    const saved = calls.find((c) => c.rpc === 'save_workout')!.payload as { p_doc: { id: string } };
    expect(saved.p_doc.id).toBe(d.id);
    expect(calls.some((c) => c.rpc === 'set_program_slot_workout')).toBe(false);
  });

  it('copies again when its own copy is also in an invite plan', async () => {
    respond = world('Upper A (Block 1)', [{ id: SLOT_A, program_id: PROGRAM }], 1);
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: doc() });
    expect(out.ok).toBe(true);
    expect(calls.some((c) => c.rpc === 'set_program_slot_workout')).toBe(true);
  });

  it('puts the days back and deletes the copy when a move fails', async () => {
    const d = doc();
    respond = world('Upper A', [{ id: SLOT_A, program_id: PROGRAM }, { id: SLOT_B, program_id: PROGRAM }], 0, SLOT_B);
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toEqual({ ok: false, code: 'workout_save_failed' });
    const back = calls.filter((c) => c.rpc === 'set_program_slot_workout').at(-1)!.payload;
    expect(back).toEqual({ p_slot_id: SLOT_A, p_workout_id: d.id });
    const del = calls.find((c) => c.op === 'delete' && c.table === 'workouts')!;
    expect(del.filters).toMatchObject({ id: COPY, workspace_id: WS, client_id: null });
  });

  it('refuses a program with none of its days on the workout, and bad input', async () => {
    respond = world('Upper A', [{ id: SLOT_OTHER, program_id: OTHER_PROGRAM }]);
    expect(await saveOnlyThisProgram({ programId: PROGRAM, doc: doc() })).toEqual({ ok: false, code: 'program_day_gone' });
    expect(await saveOnlyThisProgram({ programId: 'nope', doc: doc() })).toEqual({ ok: false, code: 'program_not_found' });
    const bad = await saveOnlyThisProgram({ programId: PROGRAM, doc: { id: 'x' } });
    expect(bad.ok).toBe(false);
    expect(calls.some((c) => c.rpc === 'save_workout')).toBe(false);
  });
});
