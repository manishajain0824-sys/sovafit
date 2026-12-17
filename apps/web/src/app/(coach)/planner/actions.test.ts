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
    in: (col: string, v: unknown) => ((call.filters[col] = v), builder),
    neq: (col: string, v: unknown) => ((call.filters[`${col}!`] = v), builder),
    is: (col: string, v: unknown) => ((call.filters[col] = v), builder),
    gte: (col: string, v: unknown) => ((call.filters[`${col}>=`] = v), builder),
    order: () => builder,
    limit: () => builder,
    maybeSingle: () => ((call.op = call.op === 'select' ? 'one' : call.op), builder),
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
import { daySwapTodayClients, saveExerciseMuscles, saveOnlyThisProgram, saveToLibrary, swapProgramDays } from './actions';

const WS = '00000000-0000-4000-8000-000000000001';
const PROGRAM = '00000000-0000-4000-8000-000000000002';
const OTHER_PROGRAM = '00000000-0000-4000-8000-000000000005';
const SLOT_A = '00000000-0000-4000-8000-000000000003';
const SLOT_B = '00000000-0000-4000-8000-000000000006';
const SLOT_OTHER = '00000000-0000-4000-8000-000000000007';
const OLD_COPY = '00000000-0000-4000-8000-000000000008';

let n = 100;
const makeId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const doc = () => addStraightBlock(emptyWorkout(makeId, 'Upper A'), { id: makeId(), name: 'Bench Press', trackingType: 'weight_reps' }, makeId);

beforeEach(() => {
  calls.length = 0;
  respond = () => ({ data: null, error: null });
});

type World = {
  /** Library workouts of the workspace: id → name. */
  workouts: Record<string, string>;
  /** Program days: which workout each uses. */
  slots: { id: string; program_id: string; workout_id: string }[];
  invites?: Record<string, number>;
  /** A slot whose move to a new workout fails. */
  failMove?: string;
  doneLogs?: boolean;
  saveError?: { code?: string; message: string };
};

/** Answers every query from `w`; the program is "Block 1". */
function world(w: World) {
  return (call: Call): Result => {
    const f = call.filters;
    if (call.table === 'programs') return { data: f.id === PROGRAM ? { name: 'Block 1' } : null };
    if (call.table === 'program_workouts') return { data: w.slots.filter((s) => s.workout_id === f.workout_id) };
    if (call.table === 'client_invite_plan_items') return { data: null, count: w.invites?.[f.workout_id as string] ?? 0 };
    if (call.table === 'workout_logs') return { data: w.doneLogs ? [{ id: 'log' }] : [] };
    if (call.table === 'workouts' && call.op === 'one') {
      const name = w.workouts[f.id as string];
      return { data: name === undefined || f.workspace_id !== WS ? null : { id: f.id, name } };
    }
    if (call.table === 'workouts' && call.op === 'select') {
      const names = ([] as string[]).concat(f.name as string | string[]);
      return { data: Object.entries(w.workouts).filter(([id, name]) => names.includes(name) && id !== f['id!']).map(([id, name]) => ({ id, name })) };
    }
    if (call.rpc === 'save_workout') return w.saveError ? { error: w.saveError } : { data: (call.payload as { p_doc: { id: string } }).p_doc.id };
    if (call.rpc === 'set_program_slot_workout') {
      const p = call.payload as { p_slot_id: string };
      return { data: p.p_slot_id !== w.failMove };
    }
    return { data: null };
  };
}

const saves = () => calls.filter((c) => c.rpc === 'save_workout').map((c) => c.payload as { p_workspace_id: string; p_doc: { id: string; name: string } });
const moves = () => calls.filter((c) => c.rpc === 'set_program_slot_workout').map((c) => c.payload as { p_slot_id: string; p_workout_id: string });

describe('saveOnlyThisProgram ("Only this program")', () => {
  it('a workout shared by two programs: only this program’s days move to a new copy', async () => {
    const d = doc();
    respond = world({
      workouts: { [d.id]: 'Upper A' },
      slots: [
        { id: SLOT_A, program_id: PROGRAM, workout_id: d.id },
        { id: SLOT_B, program_id: PROGRAM, workout_id: d.id },
        { id: SLOT_OTHER, program_id: OTHER_PROGRAM, workout_id: d.id },
      ],
    });
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toMatchObject({ ok: true, name: 'Upper A (Block 1)', days: 2 });
    const [saved] = saves();
    expect(saved!.p_workspace_id).toBe(WS);
    expect(saved!.p_doc.id).not.toBe(d.id);
    expect(saved!.p_doc.name).toBe('Upper A (Block 1)');
    expect(moves().map((m) => m.p_slot_id)).toEqual([SLOT_A, SLOT_B]);
    expect(moves().some((m) => m.p_slot_id === SLOT_OTHER)).toBe(false);
    // Every table read is held to the coach's workspace.
    for (const c of calls.filter((x) => x.table !== '')) expect(c.filters.workspace_id).toBe(WS);
  });

  it('a rename goes to the program copy; the Library workout keeps its name', async () => {
    const d = { ...doc(), name: 'Push Day' };
    respond = world({ workouts: { [d.id]: 'Upper A' }, slots: [{ id: SLOT_A, program_id: PROGRAM, workout_id: d.id }] });
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toMatchObject({ ok: true, name: 'Push Day (Block 1)' });
    const [saved] = saves();
    expect(saved!.p_doc.id).not.toBe(d.id);
    expect(saved!.p_doc.name).toBe('Push Day (Block 1)');
    expect(saves().some((x) => x.p_doc.id === d.id)).toBe(false);
  });

  it('a rename to a name whose program copy exists makes a new copy; the other copy is untouched', async () => {
    const d = { ...doc(), name: 'Lower B' };
    respond = world({
      workouts: { [d.id]: 'Upper A', [OLD_COPY]: 'Lower B (Block 1)' },
      slots: [
        { id: SLOT_A, program_id: PROGRAM, workout_id: d.id },
        { id: SLOT_B, program_id: PROGRAM, workout_id: OLD_COPY },
      ],
    });
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toMatchObject({ ok: true, name: 'Lower B (Block 1 2)' });
    expect(saves().map((x) => x.p_doc.id)).not.toContain(OLD_COPY);
    expect(moves().map((m) => m.p_slot_id)).toEqual([SLOT_A]);
  });

  it('renaming this program’s own copy to a taken name makes a new copy instead', async () => {
    const d = { ...doc(), name: 'Lower B' };
    respond = world({
      workouts: { [d.id]: 'Upper A (Block 1)', [OLD_COPY]: 'Lower B (Block 1)' },
      slots: [{ id: SLOT_A, program_id: PROGRAM, workout_id: d.id }],
    });
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toMatchObject({ ok: true, name: 'Lower B (Block 1 2)' });
    expect(saves().map((x) => x.p_doc.id)).not.toContain(d.id);
    expect(saves().map((x) => x.p_doc.id)).not.toContain(OLD_COPY);
  });

  it('a rename of this program’s own copy renames the copy in place', async () => {
    const d = { ...doc(), name: 'Push Day' };
    respond = world({ workouts: { [d.id]: 'Upper A (Block 1)' }, slots: [{ id: SLOT_A, program_id: PROGRAM, workout_id: d.id }] });
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toEqual({ ok: true, id: d.id, name: 'Push Day (Block 1)', days: 1 });
    expect(saves()[0]!.p_doc.name).toBe('Push Day (Block 1)');
  });

  it('saves this program’s own copy in place the second time', async () => {
    const d = doc();
    respond = world({ workouts: { [d.id]: 'Upper A (Block 1)' }, slots: [{ id: SLOT_A, program_id: PROGRAM, workout_id: d.id }] });
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toEqual({ ok: true, id: d.id, name: 'Upper A (Block 1)', days: 1 });
    expect(saves()[0]!.p_doc.id).toBe(d.id);
    expect(moves()).toEqual([]);
  });

  it('reuses the program’s existing copy instead of making a second one', async () => {
    const d = doc();
    respond = world({
      workouts: { [d.id]: 'Upper A', [OLD_COPY]: 'Upper A (Block 1)' },
      // The original came back onto a day of this program; the old copy is still on another of its days.
      slots: [
        { id: SLOT_A, program_id: PROGRAM, workout_id: d.id },
        { id: SLOT_B, program_id: PROGRAM, workout_id: OLD_COPY },
      ],
    });
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toEqual({ ok: true, id: OLD_COPY, name: 'Upper A (Block 1)', days: 1 });
    const [saved] = saves();
    expect(saved!.p_doc.id).toBe(OLD_COPY);
    // New row ids: the original's rows are never written into the copy.
    expect((saved!.p_doc as unknown as { blocks: { id: string }[] }).blocks[0]!.id).not.toBe(d.blocks[0]!.id);
    expect(moves()).toEqual([{ p_slot_id: SLOT_A, p_workout_id: OLD_COPY }]);
  });

  it('names a new copy uniquely when the name is taken by a workout another program uses', async () => {
    const d = doc();
    respond = world({
      workouts: { [d.id]: 'Upper A', [OLD_COPY]: 'Upper A (Block 1)' },
      slots: [
        { id: SLOT_A, program_id: PROGRAM, workout_id: d.id },
        { id: SLOT_OTHER, program_id: OTHER_PROGRAM, workout_id: OLD_COPY },
      ],
    });
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toMatchObject({ ok: true, name: 'Upper A (Block 1 2)' });
    expect(saves()[0]!.p_doc.id).not.toBe(OLD_COPY);
  });

  it('never stacks suffixes: a copy used elsewhere too is copied from its base name', async () => {
    const d = doc();
    respond = world({
      workouts: { [d.id]: 'Upper A (Block 1)' },
      slots: [
        { id: SLOT_A, program_id: PROGRAM, workout_id: d.id },
        { id: SLOT_OTHER, program_id: OTHER_PROGRAM, workout_id: d.id },
      ],
    });
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toMatchObject({ ok: true, name: 'Upper A (Block 1 2)' });
  });

  it('copies when its own copy is also in an invite plan', async () => {
    const d = doc();
    respond = world({ workouts: { [d.id]: 'Upper A (Block 1)' }, slots: [{ id: SLOT_A, program_id: PROGRAM, workout_id: d.id }], invites: { [d.id]: 1 } });
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out.ok).toBe(true);
    expect(moves().map((m) => m.p_slot_id)).toEqual([SLOT_A]);
  });

  it('puts the days back and deletes a new copy when a move fails', async () => {
    const d = doc();
    respond = world({
      workouts: { [d.id]: 'Upper A' },
      slots: [{ id: SLOT_A, program_id: PROGRAM, workout_id: d.id }, { id: SLOT_B, program_id: PROGRAM, workout_id: d.id }],
      failMove: SLOT_B,
    });
    const out = await saveOnlyThisProgram({ programId: PROGRAM, doc: d });
    expect(out).toEqual({ ok: false, code: 'workout_save_failed' });
    expect(moves().at(-1)).toEqual({ p_slot_id: SLOT_A, p_workout_id: d.id });
    const del = calls.find((c) => c.op === 'delete' && c.table === 'workouts')!;
    expect(del.filters).toMatchObject({ id: saves()[0]!.p_doc.id, workspace_id: WS, client_id: null });
  });

  it('refuses a program with none of its days on the workout, a workout outside the Library, and bad input', async () => {
    const d = doc();
    respond = world({ workouts: { [d.id]: 'Upper A' }, slots: [{ id: SLOT_OTHER, program_id: OTHER_PROGRAM, workout_id: d.id }] });
    expect(await saveOnlyThisProgram({ programId: PROGRAM, doc: d })).toEqual({ ok: false, code: 'program_day_gone' });
    respond = world({ workouts: {}, slots: [] });
    expect(await saveOnlyThisProgram({ programId: PROGRAM, doc: d })).toEqual({ ok: false, code: 'workout_not_in_library' });
    expect(await saveOnlyThisProgram({ programId: 'nope', doc: d })).toEqual({ ok: false, code: 'program_not_found' });
    expect((await saveOnlyThisProgram({ programId: PROGRAM, doc: { id: 'x' } })).ok).toBe(false);
    expect(saves()).toEqual([]);
  });

  it('turns a database failure into a failure code (never a throw)', async () => {
    const d = doc();
    respond = world({ workouts: { [d.id]: 'Upper A' }, slots: [{ id: SLOT_A, program_id: PROGRAM, workout_id: d.id }], saveError: { code: 'XX000', message: 'boom' } });
    expect(await saveOnlyThisProgram({ programId: PROGRAM, doc: d })).toEqual({ ok: false, code: 'workout_save_failed' });
  });
});

describe('saveToLibrary ("Also update the Library workout")', () => {
  it('saves a Library workout of the coach’s own workspace through save_workout', async () => {
    const d = doc();
    respond = world({ workouts: { [d.id]: 'Upper A' }, slots: [] });
    expect(await saveToLibrary(d)).toEqual({ ok: true, id: d.id });
    const own = calls.find((c) => c.table === 'workouts')!;
    expect(own.filters).toMatchObject({ id: d.id, workspace_id: WS, client_id: null });
    expect(saves()[0]).toMatchObject({ p_workspace_id: WS });
  });

  it('refuses a workout that is not in this workspace’s Library', async () => {
    respond = world({ workouts: {}, slots: [] });
    expect(await saveToLibrary(doc())).toEqual({ ok: false, code: 'workout_not_in_library' });
    expect(saves()).toEqual([]);
  });

  it('passes on a save failure, and the already-done refusal', async () => {
    const d = doc();
    respond = world({ workouts: { [d.id]: 'Upper A' }, slots: [], saveError: { code: 'XX000', message: 'boom' } });
    expect(await saveToLibrary(d)).toEqual({ ok: false, code: 'workout_save_failed' });
    respond = world({ workouts: { [d.id]: 'Upper A' }, slots: [], doneLogs: true });
    expect(await saveToLibrary(d)).toEqual({ ok: false, code: 'workout_already_done' });
    respond = world({ workouts: { [d.id]: 'Upper A' }, slots: [], saveError: { code: '23514', message: 'Workout already done' } });
    expect(await saveToLibrary(d)).toEqual({ ok: false, code: 'workout_already_done' });
  });

  it('Only this program also passes on the already-done refusal when saving its own copy in place', async () => {
    const d = doc();
    respond = world({ workouts: { [d.id]: 'Upper A (Block 1)' }, slots: [{ id: SLOT_A, program_id: PROGRAM, workout_id: d.id }], doneLogs: true });
    expect(await saveOnlyThisProgram({ programId: PROGRAM, doc: d })).toEqual({ ok: false, code: 'workout_already_done' });
  });
});

describe('saveExerciseMuscles (the Planner\'s Muscles… editor, workspace-wide)', () => {
  const BUILTIN = '00000000-0000-4000-8000-0000000000a1';
  const CUSTOM = '00000000-0000-4000-8000-0000000000a2';
  const OTHER_WS = '00000000-0000-4000-8000-0000000000ff';
  const exercises: Record<string, { id: string; source: 'builtin' | 'custom'; workspace_id: string | null }> = {
    [BUILTIN]: { id: BUILTIN, source: 'builtin', workspace_id: null },
    [CUSTOM]: { id: CUSTOM, source: 'custom', workspace_id: WS },
  };
  const answer = (call: Call): Result => {
    if (call.table === 'exercises' && call.op === 'one') return { data: exercises[String(call.filters.id)] ?? null };
    if (call.table === 'exercise_overrides' && call.op === 'update') return { data: [] };
    return { data: [{ id: 'x' }] };
  };

  it('a built-in exercise: writes this workspace\'s override row (update, then insert when there is none), never the exercise', async () => {
    respond = answer;
    expect(await saveExerciseMuscles(BUILTIN, { primary: ['Quadriceps'], secondary: ['glutes', 'quadriceps'] })).toEqual({
      ok: true,
      primary: ['quadriceps'],
      secondary: ['glutes'],
    });
    expect(calls.some((c) => c.table === 'exercises' && c.op === 'update')).toBe(false);
    const ins = calls.find((c) => c.table === 'exercise_overrides' && c.op === 'insert');
    expect(ins?.payload).toEqual({ workspace_id: WS, exercise_id: BUILTIN, primary_muscles: ['quadriceps'], secondary_muscles: ['glutes'] });
    const upd = calls.find((c) => c.table === 'exercise_overrides' && c.op === 'update');
    expect(upd?.filters).toMatchObject({ workspace_id: WS, exercise_id: BUILTIN });
  });

  it('a custom exercise of this workspace: updates the exercise itself', async () => {
    respond = answer;
    expect(await saveExerciseMuscles(CUSTOM, { primary: ['chest'], secondary: [] })).toEqual({ ok: true, primary: ['chest'], secondary: [] });
    const upd = calls.find((c) => c.table === 'exercises' && c.op === 'update');
    expect(upd?.payload).toEqual({ primary_muscles: ['chest'], secondary_muscles: [] });
    expect(upd?.filters).toMatchObject({ id: CUSTOM, workspace_id: WS, source: 'custom' });
    expect(calls.some((c) => c.table === 'exercise_overrides')).toBe(false);
  });

  it('refuses another workspace\'s custom exercise, an unknown exercise and a bad id without writing', async () => {
    respond = (c) => (c.table === 'exercises' && c.op === 'one' ? { data: { id: CUSTOM, source: 'custom', workspace_id: OTHER_WS } } : { data: [] });
    expect(await saveExerciseMuscles(CUSTOM, { primary: ['chest'], secondary: [] })).toEqual({ ok: false, code: 'exercise_not_found' });
    respond = () => ({ data: null });
    expect(await saveExerciseMuscles(BUILTIN, { primary: ['chest'], secondary: [] })).toEqual({ ok: false, code: 'exercise_not_found' });
    expect(await saveExerciseMuscles('nope', { primary: ['chest'], secondary: [] })).toEqual({ ok: false, code: 'request_invalid' });
    expect(calls.filter((c) => c.op === 'insert' || c.op === 'update')).toEqual([]);
  });

  it('reports a database failure as exercise_save_failed', async () => {
    respond = (c) => (c.table === 'exercises' && c.op === 'one' ? { data: exercises[BUILTIN] } : { data: null, error: { code: 'XX000', message: 'boom' } });
    expect(await saveExerciseMuscles(BUILTIN, { primary: ['chest'], secondary: [] })).toEqual({ ok: false, code: 'exercise_save_failed' });
  });
});

describe('swapProgramDays (whole-day swap, on Save)', () => {
  const input = { programId: PROGRAM, week: 1, dayA: 2, dayB: 4 };

  it('checks the program is in the coach workspace, then calls swap_program_days once', async () => {
    respond = (c) => (c.table === 'programs' ? { data: { id: PROGRAM } } : c.rpc === 'swap_program_days' ? { data: 3 } : {});
    expect(await swapProgramDays(input)).toEqual({ ok: true, moved: 3 });
    expect(calls[0]).toMatchObject({ table: 'programs', filters: { id: PROGRAM, workspace_id: WS } });
    const rpcs = calls.filter((c) => c.op === 'rpc');
    expect(rpcs).toEqual([expect.objectContaining({ rpc: 'swap_program_days', payload: { p_program_id: PROGRAM, p_week: 1, p_day_a: 2, p_day_b: 4 } })]);
  });

  it('refuses bad input before touching the database', async () => {
    for (const bad of [
      { ...input, programId: 'nope' },
      { ...input, dayB: 2 },
      { ...input, dayA: 0 },
      { ...input, dayB: 8 },
      { ...input, week: 0 },
      { ...input, week: 1.5 },
    ]) {
      expect(await swapProgramDays(bad)).toEqual({ ok: false, code: 'request_invalid' });
    }
    expect(calls).toHaveLength(0);
  });

  it('a program outside the workspace: program_deleted, no RPC', async () => {
    respond = () => ({ data: null });
    expect(await swapProgramDays(input)).toEqual({ ok: false, code: 'program_deleted' });
    expect(calls.some((c) => c.op === 'rpc')).toBe(false);
  });

  it('maps 42501 and 22023 to the existing messages, anything else to a save failure', async () => {
    for (const [pg, code] of [['42501', 'program_deleted'], ['22023', 'program_day_gone'], ['XX000', 'program_save_failed']] as const) {
      respond = (c) => (c.table === 'programs' ? { data: { id: PROGRAM } } : c.op === 'rpc' ? { error: { code: pg, message: 'x' } } : {});
      expect(await swapProgramDays(input)).toEqual({ ok: false, code });
    }
  });
});

describe('daySwapTodayClients (today check for the picker)', () => {
  const CLIENT = '00000000-0000-4000-8000-000000000021';
  const COPY = '00000000-0000-4000-8000-000000000022';
  const todayUtcPlus1 = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const startFor = (weekDayIndex: number) => new Date(Date.parse(`${todayUtcPlus1}T00:00:00Z`) - weekDayIndex * 86_400_000).toISOString().slice(0, 10);

  function world(logs: unknown[], copies: unknown[] = []) {
    respond = (c) => {
      if (c.table === 'program_assignments') return { data: [{ id: 'a1', client_id: CLIENT, start_date: startFor(3), end_date: null, cancelled_on: null }] };
      if (c.table === 'workspace_members') return { data: c.filters.role === 'client' ? [{ user_id: CLIENT }] : [] };
      if (c.table === 'profiles') return { data: [{ id: CLIENT, time_zone: 'UTC' }] }; // no zone known: UTC + 1 day
      if (c.table === 'workout_logs') return { data: logs };
      if (c.table === 'workouts') return { data: copies };
      return {};
    };
  }

  it('counts a current client whose today is that day and who has not logged', async () => {
    world([]);
    expect(await daySwapTodayClients({ programId: PROGRAM, week: 1 })).toEqual({ ok: true, today: { 4: 1 } });
    expect(calls.find((c) => c.table === 'program_assignments')?.filters).toMatchObject({ program_id: PROGRAM, workspace_id: WS });
  });

  it('not counted once today is logged (a started or done copy of this assignment scheduled today)', async () => {
    world([{ client_id: CLIENT, workout_id: COPY, started_at: new Date().toISOString(), finished_at: null }], [{ id: COPY, assignment_id: 'a1', scheduled_on: todayUtcPlus1 }]);
    expect(await daySwapTodayClients({ programId: PROGRAM, week: 1 })).toEqual({ ok: true, today: {} });
  });

  it('another week: nobody', async () => {
    world([]);
    expect(await daySwapTodayClients({ programId: PROGRAM, week: 2 })).toEqual({ ok: true, today: {} });
  });

  it('bad input is refused; a read error is a failure, never a guess', async () => {
    expect(await daySwapTodayClients({ programId: 'x', week: 1 })).toEqual({ ok: false, code: 'request_invalid' });
    respond = () => ({ error: { message: 'boom' } });
    expect(await daySwapTodayClients({ programId: PROGRAM, week: 1 })).toEqual({ ok: false, code: 'server_error' });
  });
});
