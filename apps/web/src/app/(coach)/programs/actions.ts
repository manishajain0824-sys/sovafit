'use server';

import { revalidatePath } from 'next/cache';
import { PROGRAM_WEEKS_MAX, ProgramInput, WorkoutDoc, codeForMessage, copyName, duplicateWorkoutDoc } from '@caltracker/shared';
import type { Database } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { loadWorkoutDoc } from '@/lib/workouts';
import type { SaveWorkoutOutcome } from '../workouts/actions';
import { workoutCheckCode } from '@/lib/action-errors';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { copyDaySuffix } from './[id]/grid-ids';
import { loadLiveSync, type LiveSyncState } from '@/lib/live-sync';

// Every action takes the workspace from the signed-in coach (requireCoach), never from the browser, and filters by
// it on top of RLS. Slot actions throw on failure: the grid has already shown the change and rolls it back.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
/** Positions are smallint in the database; a cell never holds anywhere near this many. */
const POSITION_MAX = 9999;

export type UpdateProgramOutcome = { ok: true; removedSlots: number } | ActionFailure;

export async function createProgram(input: ProgramInput): Promise<{ id: string }> {
  const { workspaceId } = await requireCoach();
  const parsed = ProgramInput.parse(input);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('programs')
    .insert({ workspace_id: workspaceId, name: parsed.name, description: parsed.description, weeks: parsed.weeks })
    .select('id')
    .single();
  if (error) throw new Error(`Could not create the program: ${error.message}`);
  revalidatePath('/programs');
  return { id: data.id };
}

export async function updateProgram(id: string, input: ProgramInput): Promise<UpdateProgramOutcome> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id)) return fail('program_not_found', 'action:programs.updateProgram');
  const parsed = ProgramInput.safeParse(input);
  if (!parsed.success) return fail(codeForMessage(parsed.error.issues[0]?.message, 'program_details_invalid'), 'action:programs.updateProgram');

  const supabase = await createServerSupabase();
  const { data: current, error: readError } = await supabase
    .from('programs')
    .select('weeks')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (readError) return fail('program_save_failed', 'action:programs.updateProgram');
  if (!current) return fail('program_deleted', 'action:programs.updateProgram');

  // Name and description first: if changing the length then fails, the worst left behind is a harmless rename.
  const { error } = await supabase
    .from('programs')
    .update({ name: parsed.data.name, description: parsed.data.description })
    .eq('id', id)
    .eq('workspace_id', workspaceId);
  if (error) return failFor(error, 'program_details_save_failed', 'action:programs.updateProgram');

  // set_program_weeks deletes slots past the new end and changes weeks in one transaction.
  let removedSlots = 0;
  if (current.weeks !== parsed.data.weeks) {
    const { data: removed, error: weeksError } = await supabase.rpc('set_program_weeks', {
      p_program_id: id,
      p_weeks: parsed.data.weeks,
    });
    if (weeksError) return fail('program_weeks_save_failed', 'action:programs.updateProgram');
    removedSlots = removed;
  }

  revalidatePath('/programs');
  revalidatePath(`/programs/${id}`);
  return { ok: true, removedSlots };
}

export async function deleteProgram(id: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id)) return fail('program_not_found', 'action:programs.deleteProgram');
  const supabase = await createServerSupabase();
  // Slots go with it (on delete cascade). Clients who were assigned it keep their calendar copies.
  const { data, error } = await supabase.from('programs').delete().eq('id', id).eq('workspace_id', workspaceId).select('id');
  if (error) return failFor(error, 'program_delete_failed', 'action:programs.deleteProgram');
  if (data.length === 0) return fail('program_already_deleted', 'action:programs.deleteProgram');
  revalidatePath('/programs');
  return { ok: true };
}

/** How many slots sit in weeks after `weeks`: what shrinking the program to `weeks` would remove. */
export async function countSlotsBeyondWeek(programId: string, weeks: number): Promise<number> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(programId) || !isInt(weeks, 0, PROGRAM_WEEKS_MAX)) return 0;
  const supabase = await createServerSupabase();
  const { count, error } = await supabase
    .from('program_workouts')
    .select('id', { count: 'exact' })
    .limit(1)
    .eq('program_id', programId)
    .eq('workspace_id', workspaceId)
    .gt('week', weeks);
  if (error) throw new Error(`Could not count workouts: ${error.message}`);
  return count ?? 0;
}

/** The program's length, or null when it isn't in this coach's workspace. */
async function programWeeks(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  programId: string,
  workspaceId: string,
): Promise<number | null> {
  const { data, error } = await supabase
    .from('programs')
    .select('weeks')
    .eq('id', programId)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the program: ${error.message}`);
  return data?.weeks ?? null;
}

/** Puts a library workout on a day. The browser makes the id, so the grid can show the chip before this returns. */
export async function addProgramWorkout(input: {
  id: string;
  programId: string;
  week: number;
  day: number;
  workoutId: string;
  /** Only to put a removed workout back (Undo): its old place on the day. Without it the workout goes last. */
  position?: number;
}): Promise<void> {
  const { workspaceId } = await requireCoach();
  const { id, programId, week, day, workoutId } = input;
  if (
    !isUuid(id) ||
    !isUuid(programId) ||
    !isUuid(workoutId) ||
    !isInt(day, 1, 7) ||
    !isInt(week, 1, PROGRAM_WEEKS_MAX) ||
    (input.position !== undefined && !isInt(input.position, 0, POSITION_MAX))
  ) {
    throw new Error('Invalid slot');
  }
  const supabase = await createServerSupabase();
  const weeks = await programWeeks(supabase, programId, workspaceId);
  if (weeks === null) throw new Error('Program not found');
  if (week > weeks) throw new Error('Week is past the end of the program');

  // Last in its cell. The database refuses (42501) a workout that isn't in this workspace's library.
  const { data: last, error: lastError } = await supabase
    .from('program_workouts')
    .select('position')
    .eq('program_id', programId)
    .eq('week', week)
    .eq('day', day)
    .order('position', { ascending: false })
    .limit(1);
  if (lastError) throw new Error(`Could not read the day: ${lastError.message}`);
  const position = input.position ?? Math.min((last[0]?.position ?? -1) + 1, POSITION_MAX);

  // Undo: if another workout already sits in its old place, the ones at or after it move down one first, so it keeps
  // its order. Done before the insert: if a move fails nothing is added (only a harmless gap is left). A free place
  // writes nothing, and a retry of a saved add finds its own row only (excluded), so it moves nothing again.
  if (input.position !== undefined) {
    const { data: later, error: laterError } = await supabase
      .from('program_workouts')
      .select('id, position')
      .eq('program_id', programId)
      .eq('week', week)
      .eq('day', day)
      .gte('position', position)
      .neq('id', id)
      .order('position', { ascending: false });
    if (laterError) throw new Error(`Could not put the workout back in order: ${laterError.message}`);
    if ((later ?? []).some((r) => r.position === position)) {
      for (const row of later ?? []) {
        const { error: bumpError } = await supabase
          .from('program_workouts')
          .update({ position: Math.min(row.position + 1, POSITION_MAX) })
          .eq('id', row.id)
          .eq('workspace_id', workspaceId);
        if (bumpError) throw new Error(`Could not put the workout back in order: ${bumpError.message}`);
      }
    }
  }

  // workspace_id is set from the program by a trigger (and the column isn't insertable), so it isn't sent; the
  // generated Insert type still lists it as required.
  const row = { id, program_id: programId, week, day, position, workout_id: workoutId } as Omit<
    Database['public']['Tables']['program_workouts']['Insert'],
    'workspace_id'
  > as Database['public']['Tables']['program_workouts']['Insert'];
  const { error } = await supabase.from('program_workouts').insert(row);
  if (error) {
    // A retry of an add whose first try was saved hits the primary key. If the row with this id is exactly the
    // slot asked for, the add already happened: report success so the grid keeps the chip.
    if (error.code === '23505') {
      const { data: existing } = await supabase
        .from('program_workouts')
        .select('program_id, week, day, workout_id')
        .eq('id', id)
        .eq('workspace_id', workspaceId)
        .maybeSingle();
      if (
        existing &&
        existing.program_id === programId &&
        existing.week === week &&
        existing.day === day &&
        existing.workout_id === workoutId
      ) {
        return;
      }
    }
    throw new Error(`Could not add the workout: ${error.message}`);
  }

}

export async function moveProgramWorkout(input: { id: string; week: number; day: number; position: number }): Promise<void> {
  const { workspaceId } = await requireCoach();
  const { id, week, day, position } = input;
  if (!isUuid(id) || !isInt(day, 1, 7) || !isInt(week, 1, PROGRAM_WEEKS_MAX) || !isInt(position, 0, POSITION_MAX)) {
    throw new Error('Invalid slot');
  }
  const supabase = await createServerSupabase();
  const { data: slot, error: readError } = await supabase
    .from('program_workouts')
    .select('program_id, programs!inner(weeks)')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (readError) throw new Error(`Could not load the slot: ${readError.message}`);
  if (!slot) throw new Error('Slot not found');
  if (week > slot.programs.weeks) throw new Error('Week is past the end of the program');

  const { data, error } = await supabase
    .from('program_workouts')
    .update({ week, day, position })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id');
  if (error) throw new Error(`Could not move the workout: ${error.message}`);
  if (data.length === 0) throw new Error('Slot not found');
}

/** Most alternates one day can have (set_program_day_alternates refuses more; ALTERNATES_MAX in [id]/alternates.ts). */
const ALTERNATES_MAX = 10;

/**
 * Workout swap: replaces the alternates of a program day (the library workouts a client may do instead), or of that day
 * in every week (`everyWeek`), in one call. Throws on failure: the panel has already shown the change and rolls it back.
 */
export async function setProgramDayAlternates(input: {
  programId: string;
  week: number;
  day: number;
  workoutIds: string[];
  everyWeek: boolean;
}): Promise<void> {
  await requireCoach();
  const { programId, week, day, workoutIds, everyWeek } = input;
  if (
    !isUuid(programId) ||
    !isInt(week, 1, PROGRAM_WEEKS_MAX) ||
    !isInt(day, 1, 7) ||
    !Array.isArray(workoutIds) ||
    workoutIds.length > ALTERNATES_MAX ||
    !workoutIds.every(isUuid) ||
    typeof everyWeek !== 'boolean'
  ) {
    throw new Error('Invalid alternates');
  }
  const supabase = await createServerSupabase();
  // RLS keeps it to this workspace's programs and library workouts (42501 otherwise).
  const { error } = await supabase.rpc('set_program_day_alternates', {
    p_program_id: programId,
    p_week: week,
    p_day: day,
    p_workout_ids: workoutIds,
    p_every_week: everyWeek,
  });
  if (error) throw new Error(`Could not save the alternates: ${error.message}`);
}

/** The slot as it was in the database when it was deleted (the page's copy can be old if another window moved it). */
export type RemovedSlot = { week: number; day: number; position: number; workoutId: string; workoutName: string };

/** Deletes the slot and returns the row that was deleted, or null if it was already gone (deleted elsewhere). */
export async function removeProgramWorkout(id: string): Promise<RemovedSlot | null> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id)) throw new Error('Invalid slot');
  const supabase = await createServerSupabase();
  // Removing a slot that's already gone is fine: the coach wanted it gone.
  const { data, error } = await supabase
    .from('program_workouts')
    .delete()
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('week, day, position, workout_id');
  if (error) throw new Error(`Could not remove the workout: ${error.message}`);
  const row = data?.[0];
  if (!row) return null;
  // The name of the workout the slot really held, so Undo never shows the page's (possibly old) name.
  const { data: workout } = await supabase.from('workouts').select('name').eq('id', row.workout_id).eq('workspace_id', workspaceId).maybeSingle();
  return { week: row.week, day: row.day, position: row.position, workoutId: row.workout_id, workoutName: workout?.name ?? '' };
}

export type DuplicateProgramOutcome = { ok: true; id: string } | ActionFailure;

/**
 * Copies a program (details and every workout on its weeks) into a new program named "<name> (copy)" in the coach's
 * workspace. duplicate_program does it in one transaction and refuses a program the caller can't see (another
 * workspace's), so a half-made copy is never left behind.
 */
export async function duplicateProgram(id: string): Promise<DuplicateProgramOutcome> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id)) return fail('program_not_found', 'action:programs.duplicateProgram');
  const supabase = await createServerSupabase();
  const { data: program, error: readError } = await supabase
    .from('programs')
    .select('name')
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (readError) return fail('program_copy_failed', 'action:programs.duplicateProgram');
  if (!program) return fail('program_deleted', 'action:programs.duplicateProgram');

  const newId = crypto.randomUUID();
  const { error } = await supabase.rpc('duplicate_program', {
    p_new_id: newId,
    p_program_id: id,
    p_name: copyName(program.name),
  });
  if (error) return failFor(error, 'program_copy_failed', 'action:programs.duplicateProgram');
  revalidatePath('/programs');
  return { ok: true, id: newId };
}

export type CopyWeekOutcome =
  | { ok: true; slots: Array<{ id: string; week: number; day: number; position: number; workoutId: string }> }
  | ActionFailure;

/** A week holds at most 7 days of a few workouts each; this only stops absurd requests. */
const COPY_IDS_MAX = 2000;

/**
 * Copies week `fromWeek` onto `toWeeks` (increasing, each once), replacing what those weeks held. The browser makes
 * the new slot ids (`ids`, in copyWeek's order from packages/shared) so the grid already shows the ids the database
 * keeps; copy_program_week reads the source week and writes the targets in one transaction, and refuses when the
 * number of ids doesn't match the saved source week. Returns the saved slots of the target weeks.
 */
export async function copyProgramWeek(input: {
  programId: string;
  fromWeek: number;
  toWeeks: number[];
  ids: string[];
}): Promise<CopyWeekOutcome> {
  await requireCoach();
  const { programId, fromWeek, toWeeks, ids } = input;
  if (
    !isUuid(programId) ||
    !isInt(fromWeek, 1, PROGRAM_WEEKS_MAX) ||
    !Array.isArray(toWeeks) ||
    toWeeks.length === 0 ||
    !toWeeks.every((w, i) => isInt(w, 1, PROGRAM_WEEKS_MAX) && w !== fromWeek && (i === 0 || w > toWeeks[i - 1]!)) ||
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > COPY_IDS_MAX ||
    !ids.every(isUuid)
  ) {
    return fail('program_copy_week_invalid', 'action:programs.copyProgramWeek');
  }
  // RLS (security invoker) limits the function to the coach's own workspace's programs.
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('copy_program_week', {
    p_program_id: programId,
    p_from: fromWeek,
    p_to: toWeeks,
    p_ids: ids,
  });
  if (error) {
    // 23514: a guard in copy_program_week; its message is written for the coach.
    // Only the code goes back; the database text stays on the server.
    if (error.code === '23514') return fail(/changed since/i.test(error.message) ? 'program_week_changed' : /no workouts/i.test(error.message) ? 'program_week_empty' : 'program_copy_week_invalid', 'action:programs.copyProgramWeek');
    if (error.code === '42501') return fail('program_deleted', 'action:programs.copyProgramWeek');
    return fail('program_copy_failed', 'action:programs.copyProgramWeek');
  }
  revalidatePath(`/programs/${programId}`);
  return {
    ok: true,
    slots: data.map((r) => ({ id: r.id, week: r.week, day: r.day, position: r.position, workoutId: r.workout_id })),
  };
}

export type LiveSyncOutcome = ({ ok: true } & LiveSyncState) | ActionFailure;

/**
 * Turns the program's Live Sync on or off. Turning it on runs the catch-up sync in the same transaction (a database
 * trigger at commit, see the 20261106011000_live_sync migration), so the status read afterwards already includes it.
 */
export async function setProgramLiveSync(id: string, on: boolean): Promise<LiveSyncOutcome> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id) || typeof on !== 'boolean') return fail('program_not_found', 'action:programs.setProgramLiveSync');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('programs')
    .update({ live_sync: on })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('id');
  if (error) return failFor(error, 'live_sync_save_failed', 'action:programs.setProgramLiveSync');
  if (data.length === 0) return fail('program_deleted', 'action:programs.setProgramLiveSync');
  const state = await loadLiveSync(supabase, workspaceId, id);
  if (!state) return fail('program_deleted', 'action:programs.setProgramLiveSync');
  return { ok: true, ...state };
}

/** The program's Live Sync status now (the program page asks after each saved change). Null when not found. */
export async function getLiveSyncStatus(id: string): Promise<LiveSyncState | null> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id)) return null;
  const supabase = await createServerSupabase();
  return loadLiveSync(supabase, workspaceId, id);
}

export type AutoProgressionOutcome = { ok: true; on: boolean } | ActionFailure;

/**
 * Turns the program's Auto progression on or off. It never changes any workout: it only decides whether the phone
 * (and the coach's views) suggest the next weight from the client's last sessions (shared nextSuggestion).
 */
export async function setProgramAutoProgression(id: string, on: boolean): Promise<AutoProgressionOutcome> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id) || typeof on !== 'boolean') return fail('program_not_found', 'action:programs.setProgramAutoProgression');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('programs')
    .update({ auto_progression: on })
    .eq('id', id)
    .eq('workspace_id', workspaceId)
    .select('auto_progression');
  if (error) return failFor(error, 'auto_progression_save_failed', 'action:programs.setProgramAutoProgression');
  const row = data[0];
  if (!row) return fail('program_deleted', 'action:programs.setProgramAutoProgression');
  return { ok: true, on: row.auto_progression };
}

/** A program day's workout as the summary card and editor show it, and where else it is used. */
export type SlotWorkout = {
  doc: WorkoutDoc;
  /** Days of this slot's program that use the workout (this one included). */
  daysInProgram: number;
  /** Other programs that use it. */
  otherPrograms: number;
  /** Open invites whose plan puts it on a new client's calendar when they join (they copy it as it is then). */
  invitePlans: number;
};

/**
 * Loads the library workout on one program day, with its uses: every program day that points at it, and every open
 * invite plan (which copies it when the client joins). Clients' calendar copies are separate workouts, so they don't
 * count. Null when the slot isn't in this coach's workspace or its workout isn't a library workout.
 */
export async function loadSlotWorkout(slotId: string): Promise<SlotWorkout | null> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(slotId)) return null;
  const supabase = await createServerSupabase();
  const { data: slot, error } = await supabase
    .from('program_workouts')
    .select('program_id, workout_id')
    .eq('id', slotId)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the day: ${error.message}`);
  if (!slot) return null;
  const [loaded, uses, invites] = await Promise.all([
    loadWorkoutDoc(supabase, slot.workout_id),
    supabase.from('program_workouts').select('program_id').eq('workout_id', slot.workout_id).eq('workspace_id', workspaceId),
    supabase
      .from('client_invite_plan_items')
      .select('id', { count: 'exact' })
      .limit(1)
      .eq('workout_id', slot.workout_id)
      .eq('workspace_id', workspaceId),
  ]);
  if (uses.error) throw new Error(`Could not count the workout's uses: ${uses.error.message}`);
  if (invites.error) throw new Error(`Could not count the workout's uses: ${invites.error.message}`);
  if (!loaded || loaded.clientId !== null) return null;
  return {
    doc: loaded.doc,
    daysInProgram: uses.data.filter((u) => u.program_id === slot.program_id).length,
    otherPrograms: new Set(uses.data.filter((u) => u.program_id !== slot.program_id).map((u) => u.program_id)).size,
    invitePlans: invites.count ?? 0,
  };
}

export type SaveSlotCopyOutcome = (SaveWorkoutOutcome & { ok: false }) | { ok: true; id: string; name: string };

/**
 * "Just Week N, Day M": saves the edited workout as a new library workout named "<name> (Week N, Day M)" (every row gets a
 * new id, as Duplicate does) and points only this program day at it. The original workout and every other day and
 * program stay as they were. If pointing the day at the copy fails, the copy is deleted again.
 */
export async function saveSlotCopy(input: { slotId: string; doc: unknown }): Promise<SaveSlotCopyOutcome> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(input.slotId)) return fail('program_day_gone', 'action:programs.saveSlotCopy');
  const parsed = WorkoutDoc.safeParse(input.doc);
  if (!parsed.success) {
    return {
      ...fail('workout_fields_invalid', 'action:programs.saveSlotCopy'),
      issues: parsed.error.issues.map((i) => ({
        path: i.path.filter((p): p is string | number => typeof p !== 'symbol'),
        message: i.message,
      })),
    };
  }
  const supabase = await createServerSupabase();
  const { data: slot, error: slotError } = await supabase
    .from('program_workouts')
    .select('program_id, week, day')
    .eq('id', input.slotId)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (slotError) return fail('workout_save_failed', 'action:programs.saveSlotCopy');
  if (!slot) return fail('program_day_gone', 'action:programs.saveSlotCopy');

  const copy = duplicateWorkoutDoc(parsed.data, () => crypto.randomUUID());
  copy.name = copyName(parsed.data.name, 100, copyDaySuffix(slot.week, slot.day));
  const { data: id, error } = await supabase.rpc('save_workout', { p_workspace_id: workspaceId, p_doc: copy });
  if (error) {
    if (error.code === '23514') return fail(workoutCheckCode(error.message), 'action:programs.saveSlotCopy');
    return fail('workout_save_failed', 'action:programs.saveSlotCopy');
  }
  const { data: moved, error: moveError } = await supabase.rpc('set_program_slot_workout', {
    p_slot_id: input.slotId,
    p_workout_id: id,
  });
  if (moveError || !moved) {
    await supabase.from('workouts').delete().eq('id', id).eq('workspace_id', workspaceId).is('client_id', null);
    return fail('workout_save_failed', 'action:programs.saveSlotCopy');
  }
  revalidatePath('/workouts');
  revalidatePath(`/programs/${slot.program_id}`);
  return { ok: true, id, name: copy.name };
}
