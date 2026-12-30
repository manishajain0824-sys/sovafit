import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The server refuses dates the dashboard already blocks, so a stale or hand-made request can't slip a single workout
// into the past or start a program more than 7 days back. "Today" comes from the browser and must be within a day
// of the server's UTC date.
type Call = { op: string; rpc?: string; payload?: unknown };
const calls: Call[] = [];
let rpcError: { code: string; message: string; hint?: string } | null = null;
/** How many completed logs the planned workout has (what moveClientWorkout checks before moving). */
let completedLogs = 0;
/** The calendar workout clientWorkoutExists finds. */
let found: { id: string; scheduled_on: string } | null = null;

function query(table: string): unknown {
  const call: Call = { op: 'select' };
  const builder = {
    select: () => builder,
    update: (payload: unknown) => ((call.op = 'update'), (call.payload = payload), builder),
    eq: () => builder,
    limit: () => builder,
    not: () => builder,
    maybeSingle: () => Promise.resolve({ data: found, error: null }),
    then: (ok: (r: unknown) => unknown, fail: (e: unknown) => unknown) => {
      calls.push(call);
      const count = table === 'workout_logs' ? completedLogs : 1;
      return Promise.resolve({ data: [{ id: 'x' }], error: null, count }).then(ok, fail);
    },
  };
  return builder;
}
const supabase = {
  from: query,
  rpc: (name: string, payload: unknown) => {
    calls.push({ op: 'rpc', rpc: name, payload });
    return Promise.resolve({ data: rpcError ? null : ASSIGNMENT, error: rpcError });
  },
};

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));

import { assignProgram, clientWorkoutExists, giveAnyTimeADay, moveAddedWorkout, moveClientWorkout, removeAddedWorkout, scheduleWorkout, shareNewWorkoutWithoutADay, swapClientWorkout, takeBackAnyTime } from './actions';

const ASSIGNMENT = '00000000-0000-4000-8000-000000000001';
const PROGRAM = '00000000-0000-4000-8000-000000000002';
const CLIENT = '00000000-0000-4000-8000-000000000003';
const WORKOUT = '00000000-0000-4000-8000-000000000004';
const NEW_ID = '00000000-0000-4000-8000-000000000005';

beforeEach(() => {
  calls.length = 0;
  rpcError = null;
  completedLogs = 0;
  found = null;
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-05T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const rpcs = () => calls.filter((c) => c.op === 'rpc' || c.op === 'update');

describe('scheduleWorkout', () => {
  const input = { newId: NEW_ID, workoutId: WORKOUT, clientId: CLIENT, date: '2026-11-05', today: '2026-11-05' };

  it('adds a workout today or later', async () => {
    expect(await scheduleWorkout(input)).toEqual({ ok: true });
    expect(await scheduleWorkout({ ...input, date: '2026-12-01' })).toEqual({ ok: true });
    expect(rpcs()).toHaveLength(2);
  });

  it("refuses a date before the browser's today", async () => {
    expect(await scheduleWorkout({ ...input, date: '2026-11-04' })).toEqual({ ok: false, code: 'date_in_past' });
    expect(rpcs()).toHaveLength(0);
  });

  it("uses the browser's today, which may be a day either side of UTC", async () => {
    // Auckland is already on the 6th, so the 5th is the past there.
    expect(await scheduleWorkout({ ...input, today: '2026-11-06' })).toMatchObject({ ok: false });
    // Los Angeles is still on the 4th, so the 4th is fine there.
    expect(await scheduleWorkout({ ...input, date: '2026-11-04', today: '2026-11-04' })).toEqual({ ok: true });
  });

  it('says clearly when the same id was already used for a different workout or day', async () => {
    rpcError = { code: '23505', message: 'duplicate key value violates unique constraint "workouts_pkey"' };
    expect(await scheduleWorkout(input)).toEqual({
      ok: false,
      code: 'schedule_conflict',
    });
  });

  it('refuses a "today" more than a day from UTC', async () => {
    const out = await scheduleWorkout({ ...input, date: '2026-11-01', today: '2026-11-01' });
    expect(out.ok).toBe(false);
    expect(out.ok ? '' : out.code).toBe('date_bad_today');
    expect(rpcs()).toHaveLength(0);
  });
});

describe('moveClientWorkout', () => {
  it('moves to today or later', async () => {
    expect(await moveClientWorkout({ workoutId: WORKOUT, date: '2026-11-09', today: '2026-11-05' })).toEqual({ ok: true });
    expect(rpcs()).toHaveLength(1);
  });

  it('refuses a past date and a far-off today', async () => {
    expect(await moveClientWorkout({ workoutId: WORKOUT, date: '2026-11-04', today: '2026-11-05' })).toEqual({
      ok: false,
      code: 'date_in_past',
    });
    expect(await moveClientWorkout({ workoutId: WORKOUT, date: '2026-12-04', today: '2026-12-01' })).toMatchObject({ ok: false });
    expect(rpcs()).toHaveLength(0);
  });

  it('refuses to move a workout the client has already done, and changes nothing', async () => {
    completedLogs = 1;
    expect(await moveClientWorkout({ workoutId: WORKOUT, date: '2026-11-09', today: '2026-11-05' })).toEqual({
      ok: false,
      code: 'workout_move_done',
    });
    expect(rpcs()).toHaveLength(0);
  });
});

describe('assignProgram', () => {
  const input = { assignmentId: ASSIGNMENT, programId: PROGRAM, clientId: CLIENT, startDate: '2026-11-09', today: '2026-11-05' };

  it('assigns from up to 7 days ago', async () => {
    expect(await assignProgram({ ...input, startDate: '2026-10-29' })).toMatchObject({ ok: true });
    expect(await assignProgram(input)).toMatchObject({ ok: true });
  });

  it('refuses a start 8 days ago and a far-off today', async () => {
    expect(await assignProgram({ ...input, startDate: '2026-10-28' })).toEqual({
      ok: false,
      code: 'program_start_too_early',
    });
    expect(await assignProgram({ ...input, today: '2026-11-08' })).toMatchObject({ ok: false });
    expect(rpcs()).toHaveLength(0);
  });
});

describe('swapClientWorkout', () => {
  const LIBRARY = '00000000-0000-4000-8000-000000000006';
  it('swaps in one database call (swap_client_workout), all or nothing', async () => {
    expect(await swapClientWorkout({ workoutId: WORKOUT, libraryId: LIBRARY })).toEqual({ ok: true });
    expect(rpcs()).toEqual([{ op: 'rpc', rpc: 'swap_client_workout', payload: { p_workout_id: WORKOUT, p_library_id: LIBRARY } }]);
  });

  it('says why when the database refuses: started or done, not allowed, paused', async () => {
    rpcError = { code: '55000', message: 'workout_started' };
    expect(await swapClientWorkout({ workoutId: WORKOUT, libraryId: LIBRARY })).toEqual({ ok: false, code: 'swap_started' });
    rpcError = { code: '42501', message: 'no' };
    expect(await swapClientWorkout({ workoutId: WORKOUT, libraryId: LIBRARY })).toEqual({ ok: false, code: 'swap_not_allowed' });
    rpcError = { code: 'PT429', message: 'client_paused' };
    expect(await swapClientWorkout({ workoutId: WORKOUT, libraryId: LIBRARY })).toEqual({ ok: false, code: 'client_paused' });
    rpcError = { code: 'XX000', message: 'boom' };
    expect(await swapClientWorkout({ workoutId: WORKOUT, libraryId: LIBRARY })).toEqual({ ok: false, code: 'swap_save_failed' });
  });

  it('refuses ids that are not ids, without calling the database', async () => {
    expect(await swapClientWorkout({ workoutId: 'nope', libraryId: WORKOUT })).toEqual({ ok: false, code: 'swap_not_allowed' });
    expect(rpcs()).toEqual([]);
  });
});

describe('giveAnyTimeADay', () => {
  const input = { itemId: WORKOUT, newId: NEW_ID, date: '2026-11-06', today: '2026-11-05' };

  it('plans a copy for the day with give_any_time_a_day', async () => {
    const out = await giveAnyTimeADay(input);
    expect(out).toEqual({ ok: true });
    expect(rpcs()).toEqual([{ op: 'rpc', rpc: 'give_any_time_a_day', payload: { p_item_id: WORKOUT, p_new_id: NEW_ID, p_date: '2026-11-06' } }]);
  });

  it('refuses a past day, a bad device date and bad ids without calling the database', async () => {
    expect((await giveAnyTimeADay({ ...input, date: '2026-11-04' })).ok).toBe(false);
    expect((await giveAnyTimeADay({ ...input, today: '2026-12-25' })).ok).toBe(false);
    expect((await giveAnyTimeADay({ ...input, itemId: 'nope' })).ok).toBe(false);
    expect(rpcs()).toHaveLength(0);
  });

  it('says a taken-back item was taken back, and a client no longer the coach\'s is refused', async () => {
    rpcError = { code: '55000', message: 'taken back', hint: 'taken_back' };
    const taken = await giveAnyTimeADay(input);
    expect(taken.ok ? '' : taken.code).toBe('any_time_taken_back');
    rpcError = { code: '42501', message: 'no' };
    const gone = await giveAnyTimeADay(input);
    expect(gone.ok ? '' : gone.code).toBe('client_not_current');
  });
});

describe('takeBackAnyTime', () => {
  it('takes the item back with take_back_any_time', async () => {
    expect(await takeBackAnyTime({ itemId: WORKOUT })).toEqual({ ok: true });
    expect(rpcs()).toEqual([{ op: 'rpc', rpc: 'take_back_any_time', payload: { p_item_id: WORKOUT } }]);
  });

  it('gives a plain message while the client is doing it', async () => {
    rpcError = { code: '55000', message: 'in progress', hint: 'in_progress' };
    const out = await takeBackAnyTime({ itemId: WORKOUT });
    expect(out.ok ? '' : out.code).toBe('any_time_in_progress');
  });

  it('refuses a bad id and a client no longer the coach\'s', async () => {
    expect((await takeBackAnyTime({ itemId: 'x' })).ok).toBe(false);
    expect(rpcs()).toHaveLength(0);
    rpcError = { code: '42501', message: 'no' };
    const out = await takeBackAnyTime({ itemId: WORKOUT });
    expect(out.ok ? '' : out.code).toBe('client_not_current');
  });
});

describe('clientWorkoutExists', () => {
  it('finds a save that landed, and with a day only while it is still on that day', async () => {
    expect(await clientWorkoutExists(NEW_ID, '2026-11-25')).toBe(false);
    found = { id: NEW_ID, scheduled_on: '2026-11-25' };
    expect(await clientWorkoutExists(NEW_ID)).toBe(true);
    expect(await clientWorkoutExists(NEW_ID, '2026-11-25')).toBe(true);
    // The coach moved it after the lost answer: it is not "planned for the 25th".
    found = { id: NEW_ID, scheduled_on: '2026-11-27' };
    expect(await clientWorkoutExists(NEW_ID, '2026-11-25')).toBe(false);
    expect(await clientWorkoutExists(NEW_ID)).toBe(true);
  });
});

describe('shareNewWorkoutWithoutADay', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const set = { id: id(14), setType: 'normal', targetRepsMin: 12, targetRepsMax: 12, targetWeightKg: null, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 45, note: null };
  const exercise = { id: id(13), exerciseId: id(20), exerciseName: 'Step-Down', trackingType: 'reps', note: null, sets: [set], substitutes: [] };
  const doc = { id: id(11), name: 'Corrective – John', notes: null, sections: [], blocks: [{ id: id(12), sectionId: null, kind: 'straight', exercises: [exercise] }] };
  it('puts the workout in the Any time list, in the coach’s own workspace', async () => {
    expect(await shareNewWorkoutWithoutADay({ clientId: CLIENT, doc })).toEqual({ ok: true });
    expect(rpcs()).toMatchObject([{ rpc: 'share_new_workout_any_time', payload: { p_workspace_id: 'ws', p_client_id: CLIENT, p_doc: { id: doc.id, name: doc.name } } }]);
  });

  it('refuses a bad workout or client id before the database', async () => {
    expect((await shareNewWorkoutWithoutADay({ clientId: CLIENT, doc: { name: 'x' } })).ok).toBe(false);
    expect((await shareNewWorkoutWithoutADay({ clientId: 'x', doc })).ok).toBe(false);
    expect(rpcs()).toHaveLength(0);
  });

  it.each([
    [{ code: '42501', message: 'no' }, 'client_not_current'],
    [{ code: '55000', message: 'taken back', hint: 'taken_back' }, 'any_time_taken_back'],
    [{ code: '23505', message: 'used' }, 'schedule_conflict'],
    [{ code: 'XX000', message: 'boom' }, 'any_time_save_failed'],
  ])('says what went wrong: %o', async (error, code) => {
    rpcError = error;
    expect(await shareNewWorkoutWithoutADay({ clientId: CLIENT, doc })).toMatchObject({ ok: false, code });
  });
});

describe('a workout the client added to a coming day', () => {
  const move = () => moveAddedWorkout({ addedId: WORKOUT, date: '2026-11-06', today: '2026-11-05' });
  const refusals = [
    [{ code: '22023', message: 'x', hint: 'started' }, 'added_started'],
    [{ code: '55000', message: 'x', hint: 'removed' }, 'added_removed'],
    [{ code: '22023', message: 'x', hint: 'day' }, 'added_day'],
    [{ code: '42501', message: 'x' }, 'added_not_allowed'],
    [{ code: 'PT429', message: 'client_paused', hint: 'client_paused' }, 'client_paused'],
    [{ code: 'XX000', message: 'x' }, 'added_save_failed'],
  ] as const;

  it('moves with move_added_workout, never an update of workouts', async () => {
    expect(await move()).toEqual({ ok: true });
    expect(calls).toEqual([{ op: 'rpc', rpc: 'move_added_workout', payload: { p_id: WORKOUT, p_day: '2026-11-06' } }]);
  });

  it('removes with remove_added_workout', async () => {
    expect(await removeAddedWorkout({ addedId: WORKOUT })).toEqual({ ok: true });
    expect(calls).toEqual([{ op: 'rpc', rpc: 'remove_added_workout', payload: { p_id: WORKOUT } }]);
  });

  it.each(refusals)('has words for %o', async (error, code) => {
    rpcError = error;
    for (const out of [await move(), await removeAddedWorkout({ addedId: WORKOUT })]) expect(out.ok ? '' : out.code).toBe(code);
  });

  it('refuses a bad id or a past day before asking the server', async () => {
    expect((await removeAddedWorkout({ addedId: 'x' })).ok).toBe(false);
    expect((await moveAddedWorkout({ addedId: 'x', date: '2026-11-06', today: '2026-11-05' })).ok).toBe(false);
    expect((await moveAddedWorkout({ addedId: WORKOUT, date: '2026-11-04', today: '2026-11-05' })).ok).toBe(false);
    expect(calls).toEqual([]);
  });
});
