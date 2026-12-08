import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkoutLogDoc, addStraightBlock, emptyWorkout, type WorkoutDoc } from '@caltracker/shared';

// "+ New workout" on a client's calendar (createClientWorkout) and "Save to Library" in a calendar workout's ⋯ menu
// (saveToLibrary). The database does the real checks (create_client_workout, save_workout, schedule_workout); these
// tests pin what the actions send and how they answer.

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const CLIENT = '00000000-0000-4000-8000-0000000000c2';
const NEW_ID = '00000000-0000-4000-8000-0000000000aa';
const CAL = '00000000-0000-4000-8000-0000000000bb';

type Rpc = { name: string; payload: Record<string, unknown> };
const rpcs: Rpc[] = [];
let rpcErrors: Record<string, { code: string; message: string } | undefined> = {};
let libraryNames: string[] = [];
let loaded: { doc: WorkoutDoc; clientId: string | null; scheduledOn: string | null } | null = null;

/** The workspace ids the action filtered workout_logs by (the session's must be one of them). */
const logFilters: Array<[string, unknown]> = [];
let logWorkspace = 'ws';
function query(table: string): unknown {
  const filters: Array<[string, unknown]> = [];
  const builder = {
    select: () => builder,
    eq: (col: string, v: unknown) => {
      filters.push([col, v]);
      if (table === 'workout_logs') logFilters.push([col, v]);
      return builder;
    },
    is: () => builder,
    not: () => builder,
    maybeSingle: () =>
      Promise.resolve(
        table === 'workout_logs'
          ? {
              data: loadedLog && filters.some(([c, v]) => c === 'workspace_id' && v === logWorkspace) ? { id: loadedLog.log.id } : null,
              error: null,
            }
          : table === 'profiles'
          ? { data: { first_name: 'Vera' }, error: null }
          : { data: loaded ? { id: CAL, scheduled_on: loaded.scheduledOn, client_id: loaded.clientId } : null, error: null },
      ),
    then: (ok: (r: unknown) => unknown, fail: (e: unknown) => unknown) =>
      Promise.resolve({ data: libraryNames.map((name) => ({ name })), error: null }).then(ok, fail),
  };
  return builder;
}
const supabase = {
  from: query,
  rpc: (name: string, payload: Record<string, unknown>) => {
    rpcs.push({ name, payload });
    const error = rpcErrors[name] ?? null;
    const data = name === 'save_workout' ? (payload.p_doc as { id: string }).id : null;
    return Promise.resolve({ data: error ? null : data, error });
  },
};

vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));
vi.mock('@/lib/workouts', () => ({ loadWorkoutDoc: () => Promise.resolve(loaded) }));
let loadedLog: { log: WorkoutLogDoc; clientId: string } | null = null;
vi.mock('@/lib/logs', () => ({ loadLog: () => Promise.resolve(loadedLog) }));

import { createClientWorkout, saveLoggedToLibrary, saveToLibrary } from './actions';

const doc = (name = 'Vera - Upper') =>
  addStraightBlock(emptyWorkout(id, name), { id: id(), name: 'Barbell Squat', trackingType: 'weight_reps' }, id);

beforeEach(() => {
  rpcs.length = 0;
  rpcErrors = {};
  libraryNames = [];
  loaded = null;
  loadedLog = null;
  logWorkspace = 'ws';
  logFilters.length = 0;
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-20T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('createClientWorkout', () => {
  const LIB_ID = '00000000-0000-4000-8000-0000000000cc';
  const input = (alsoLibrary: boolean, d = doc()) => ({ doc: d, clientId: CLIENT, date: '2026-11-20', today: '2026-11-20', alsoLibrary, newId: NEW_ID, libraryId: LIB_ID });

  it('puts the workout on the client’s day only, never in the Library', async () => {
    const d = doc();
    expect(await createClientWorkout(input(false, d))).toEqual({ ok: true, id: d.id });
    expect(rpcs.map((r) => r.name)).toEqual(['create_client_workout']);
    expect(rpcs[0]!.payload).toMatchObject({ p_workspace_id: 'ws', p_client_id: CLIENT, p_date: '2026-11-20' });
  });

  it('with "Also save to Library" saves it to the Library, then puts that on the day the usual way', async () => {
    const d = doc();
    expect(await createClientWorkout(input(true, d))).toEqual({ ok: true, id: NEW_ID });
    expect(rpcs.map((r) => r.name)).toEqual(['save_workout', 'schedule_workout']);
    // The Library copy has its own ids, so flipping the box between retries never collides with the calendar's.
    const lib = rpcs[0]!.payload.p_doc as WorkoutDoc;
    expect(lib.id).toBe(LIB_ID);
    expect(lib.name).toBe(d.name);
    expect(lib.blocks[0]!.id).not.toBe(d.blocks[0]!.id);
    expect(rpcs[1]!.payload).toMatchObject({ p_new_id: NEW_ID, p_workout_id: LIB_ID, p_client_id: CLIENT, p_date: '2026-11-20' });
  });

  it('refuses a past day and an empty workout before writing anything', async () => {
    expect(await createClientWorkout({ ...input(false), date: '2026-11-19' })).toMatchObject({ ok: false, code: 'date_in_past' });
    expect(await createClientWorkout(input(false, emptyWorkout(id, 'Empty')))).toMatchObject({ ok: false, code: 'workout_fields_invalid' });
    expect(rpcs).toHaveLength(0);
  });

  it('says so when the client is no longer theirs', async () => {
    rpcErrors.create_client_workout = { code: '42501', message: 'no' };
    expect(await createClientWorkout(input(false))).toMatchObject({ ok: false, code: 'client_not_current' });
  });
});

describe('saveToLibrary', () => {
  beforeEach(() => {
    loaded = { doc: { ...doc('Monday Upper'), notes: 'Knee still sore: go light' }, clientId: CLIENT, scheduledOn: '2026-11-20' };
  });

  it('saves the plan as a new library workout with fresh ids', async () => {
    const outcome = await saveToLibrary({ workoutId: CAL });
    expect(outcome).toMatchObject({ ok: true, name: 'Monday Upper' });
    const saved = rpcs[0]!.payload.p_doc as WorkoutDoc & { rememberChoices: boolean };
    expect(rpcs[0]!.name).toBe('save_workout');
    expect(saved.id).not.toBe(loaded!.doc.id);
    expect(saved.blocks[0]!.id).not.toBe(loaded!.doc.blocks[0]!.id);
    expect(saved.blocks[0]!.exercises[0]!.sets).toHaveLength(loaded!.doc.blocks[0]!.exercises[0]!.sets.length);
    expect(saved.rememberChoices).toBe(false);
    // The workout's own notes are about this client: they stay on the calendar.
    expect(saved.notes).toBeNull();
  });

  it('on a name clash saves nothing and suggests "<name> (<first name>, <day>)"', async () => {
    libraryNames = ['monday upper'];
    expect(await saveToLibrary({ workoutId: CAL })).toMatchObject({
      ok: false,
      code: 'library_name_taken',
      suggestion: 'Monday Upper (Vera, Fri 20 Nov)',
    });
    expect(rpcs).toHaveLength(0);
    expect(await saveToLibrary({ workoutId: CAL, name: 'Monday Upper (Vera, Fri 20 Nov)' })).toMatchObject({ ok: true });
  });

  it('refuses a workout that is not on a client calendar', async () => {
    loaded = null;
    expect(await saveToLibrary({ workoutId: CAL })).toMatchObject({ ok: false, code: 'workout_not_found' });
    expect(await saveToLibrary({ workoutId: 'nope' })).toMatchObject({ ok: false, code: 'request_invalid' });
  });
});

describe('saveLoggedToLibrary', () => {
  const LOG = '00000000-0000-4000-8000-0000000000dd';
  const DONE = '2026-12-07T17:00:00Z';
  const logged = (completedAt: string | null = DONE, status: 'completed' | 'in_progress' = 'completed') =>
    WorkoutLogDoc.parse({
      id: LOG,
      workoutId: CAL,
      name: 'Monday Upper',
      status,
      startedAt: DONE,
      finishedAt: status === 'completed' ? DONE : null,
      lastActivityAt: DONE,
      autoFinished: false,
      revision: 1,
      notes: 'Felt strong',
      blocks: [
        {
          id: id(),
          kind: 'straight',
          exercises: [
            {
              id: id(),
              exerciseId: id(),
              exerciseName: 'Seated Cable Row',
              trackingType: 'weight_reps',
              plannedWorkoutExerciseId: null,
              swappedFromExerciseId: id(),
              note: null,
              sets: [
                {
                  id: id(),
                  setType: 'normal',
                  target: { repsMin: null, repsMax: null, weightKg: null, durationS: null, distanceM: null, toFailure: false, restSeconds: null },
                  actualReps: 10,
                  actualWeightKg: 45,
                  actualDurationS: null,
                  actualDistanceM: null,
                  completedAt,
                },
              ],
            },
          ],
        },
      ],
    });

  it('saves what was done (the swapped exercise, actual reps and weight) as a new library workout', async () => {
    loadedLog = { log: logged(), clientId: CLIENT };
    expect(await saveLoggedToLibrary({ logId: LOG })).toMatchObject({ ok: true, name: 'Monday Upper' });
    expect(rpcs.map((r) => r.name)).toEqual(['save_workout']);
    const saved = rpcs[0]!.payload.p_doc as WorkoutDoc & { rememberChoices: boolean };
    expect(rpcs[0]!.payload.p_workspace_id).toBe('ws');
    expect(saved.id).not.toBe(LOG);
    expect(saved.notes).toBeNull();
    expect(saved.rememberChoices).toBe(false);
    const ex = saved.blocks[0]!.exercises[0]!;
    expect(ex.exerciseName).toBe('Seated Cable Row');
    expect([ex.sets[0]!.targetRepsMin, ex.sets[0]!.targetRepsMax, ex.sets[0]!.targetWeightKg]).toEqual([10, 10, 45]);
  });

  it('on a name clash saves nothing and suggests "<name> (<first name>, <day>, as done)"', async () => {
    loadedLog = { log: logged(), clientId: CLIENT };
    libraryNames = ['Monday Upper'];
    expect(await saveLoggedToLibrary({ logId: LOG })).toMatchObject({
      ok: false,
      code: 'library_name_taken',
      suggestion: 'Monday Upper (Vera, Mon 7 Dec, as done)',
    });
    expect(rpcs).toHaveLength(0);
    expect(await saveLoggedToLibrary({ logId: LOG, name: 'Monday Upper (as done)' })).toMatchObject({ ok: true, name: 'Monday Upper (as done)' });
  });

  it('refuses a log of another workspace the coach can also read (coach of two workspaces), copying nothing', async () => {
    loadedLog = { log: logged(), clientId: CLIENT };
    logWorkspace = 'other-ws';
    expect(await saveLoggedToLibrary({ logId: LOG })).toMatchObject({ ok: false, code: 'workout_not_found' });
    expect(logFilters).toContainEqual(['workspace_id', 'ws']);
    expect(rpcs).toHaveLength(0);
  });

  it('refuses a log it cannot see, one not finished, and one with nothing done', async () => {
    expect(await saveLoggedToLibrary({ logId: 'nope' })).toMatchObject({ ok: false, code: 'request_invalid' });
    expect(await saveLoggedToLibrary({ logId: LOG })).toMatchObject({ ok: false, code: 'workout_not_found' });
    loadedLog = { log: logged(DONE, 'in_progress'), clientId: CLIENT };
    expect(await saveLoggedToLibrary({ logId: LOG })).toMatchObject({ ok: false, code: 'log_not_done' });
    expect(rpcs).toHaveLength(0);
  });
});
