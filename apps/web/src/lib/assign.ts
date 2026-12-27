import type { SupabaseClient } from '@supabase/supabase-js';
import { codeForMessage, isPlausibleToday, localToday, programStartError, scheduleDateError } from '@caltracker/shared';
import type { Database, ErrorCode, IsoDate } from '@caltracker/shared';
import { fail, failFor, type ActionFailure } from '@/lib/action-result';

// Server-only helpers behind every "put this on a client's calendar" action: the calendar's own dialogs and the
// library's Assign to several clients. Each call is one database function (schedule_workout or assign_program),
// which checks the caller coaches the workspace and the client is a current client (42501 otherwise) and copies the
// workout(s) in one transaction: all or nothing for that client. Copies go through copy_workout, so Live Sync's
// bookkeeping (planned_on, source_hash) is set the same way whichever screen assigned it.

export type Outcome<T extends object = object> = ({ ok: true } & T) | ActionFailure;

/**
 * Date rules (single workouts today or later, programs from up to 7 days back) are measured from the coach's own
 * today, which only the browser knows. The browser sends it; it must be within a day of UTC's date here, so it can't
 * be moved far to get round the rules.
 */
export const todayError = (today: IsoDate): ErrorCode | null => (isPlausibleToday(today, localToday('UTC')) ? null : 'date_bad_today');

/** The code of a shared date rule's message (each one is in the error-code list). */
export const dateCode = (message: string | null): ErrorCode | null => (message ? codeForMessage(message, 'assign_date_invalid') : null);

/** schedule_workout: one library workout onto one client's day (today or later). */
export async function scheduleOne(
  supabase: SupabaseClient<Database>,
  i: { newId: string; workoutId: string; clientId: string; date: IsoDate; today: IsoDate },
): Promise<Outcome> {
  const dateError = dateCode(scheduleDateError(i.date, i.today));
  if (dateError) return fail(dateError, 'action:assign.scheduleOne');
  const { error } = await supabase.rpc('schedule_workout', {
    p_new_id: i.newId,
    p_workout_id: i.workoutId,
    p_client_id: i.clientId,
    p_date: i.date,
  });
  if (error) {
    if (error.code === '42501') return fail('client_not_current', 'action:assign.scheduleOne');
    if (error.code === '23505') return fail('schedule_conflict', 'action:assign.scheduleOne');
    return failFor(error, 'schedule_save_failed', 'action:assign.scheduleOne');
  }
  return { ok: true };
}

/** assign_program: a program onto one client's calendar from a start date (up to 7 days back). Counts the copies. */
export async function assignOne(
  supabase: SupabaseClient<Database>,
  i: { assignmentId: string; programId: string; clientId: string; startDate: IsoDate; today: IsoDate },
): Promise<Outcome<{ count: number }>> {
  const dateError = dateCode(programStartError(i.startDate, i.today));
  if (dateError) return fail(dateError, 'action:assign.assignOne');
  const { data: id, error } = await supabase.rpc('assign_program', {
    p_assignment_id: i.assignmentId,
    p_program_id: i.programId,
    p_client_id: i.clientId,
    p_start_date: i.startDate,
  });
  if (error) {
    if (error.code === '42501') return fail('client_not_current', 'action:assign.assignOne');
    if (error.code === '23505') return fail('assign_conflict', 'action:assign.assignOne');
    return failFor(error, 'assign_save_failed', 'action:assign.assignOne');
  }
  const { count, error: countError } = await supabase
    .from('workouts')
    .select('id', { count: 'exact' })
    .limit(1)
    .eq('assignment_id', id);
  return { ok: true, count: countError ? 0 : (count ?? 0) };
}

/**
 * copy_client_workout: a client's calendar workout as it is (with the coach's changes) onto one client's day (today
 * or later). The copy is a single customised workout, so Live Sync never touches it.
 */
export async function copyOne(
  supabase: SupabaseClient<Database>,
  i: { newId: string; sourceId: string; clientId: string; date: IsoDate; today: IsoDate },
): Promise<Outcome> {
  const dateError = dateCode(scheduleDateError(i.date, i.today));
  if (dateError) return fail(dateError, 'action:assign.copyOne');
  const { error } = await supabase.rpc('copy_client_workout', {
    p_source: i.sourceId,
    p_new_id: i.newId,
    p_client_id: i.clientId,
    p_date: i.date,
  });
  if (error) {
    if (error.code === '42501') return fail('copy_not_client', 'action:assign.copyOne');
    if (error.code === '23505') return fail('copy_conflict', 'action:assign.copyOne');
    return failFor(error, 'copy_save_failed', 'action:assign.copyOne');
  }
  return { ok: true };
}

/**
 * share_workout_any_time: one library workout onto one client's "Any time" list (no day). One client has it once:
 * a second share while it is still in their list is refused with 23505 and the hint already_shared (two coaches at
 * once, or a stale dialog). The same id again after a take back is 55000 taken_back.
 */
export async function shareOne(
  supabase: SupabaseClient<Database>,
  i: { newId: string; workoutId: string; clientId: string },
): Promise<Outcome> {
  const { error } = await supabase.rpc('share_workout_any_time', {
    p_new_id: i.newId,
    p_workout_id: i.workoutId,
    p_client_id: i.clientId,
  });
  if (error) {
    if (error.code === '42501') return fail('client_not_current', 'action:assign.shareOne');
    if (error.code === '23505') return fail(error.hint === 'already_shared' ? 'any_time_already_shared' : 'schedule_conflict', 'action:assign.shareOne');
    if (error.code === '55000' && error.hint === 'taken_back') return fail('any_time_taken_back', 'action:assign.shareOne');
    return failFor(error, 'any_time_save_failed', 'action:assign.shareOne');
  }
  return { ok: true };
}

/**
 * give_any_time_a_day: an ordinary planned copy of the item on `date` (today or later); the item stays in the client's
 * Any time list. Refused for a taken-back item (55000 taken_back).
 */
export async function giveDayOne(
  supabase: SupabaseClient<Database>,
  i: { itemId: string; newId: string; date: IsoDate; today: IsoDate },
): Promise<Outcome> {
  const dateError = dateCode(scheduleDateError(i.date, i.today));
  if (dateError) return fail(dateError, 'action:assign.giveDayOne');
  const { error } = await supabase.rpc('give_any_time_a_day', { p_item_id: i.itemId, p_new_id: i.newId, p_date: i.date });
  if (error) {
    if (error.code === '42501') return fail('client_not_current', 'action:assign.giveDayOne');
    if (error.code === '23505') return fail('schedule_conflict', 'action:assign.giveDayOne');
    if (error.code === '55000' && error.hint === 'taken_back') return fail('any_time_taken_back', 'action:assign.giveDayOne');
    return failFor(error, 'any_time_save_failed', 'action:assign.giveDayOne');
  }
  return { ok: true };
}

/** take_back_any_time: off the client's list (planned days and finished sessions stay). Refused while a session is going. */
export async function takeBackOne(supabase: SupabaseClient<Database>, i: { itemId: string }): Promise<Outcome> {
  const { error } = await supabase.rpc('take_back_any_time', { p_item_id: i.itemId });
  if (error) {
    if (error.code === '42501') return fail('client_not_current', 'action:assign.takeBackOne');
    if (error.code === '55000' && error.hint === 'in_progress') return fail('any_time_in_progress', 'action:assign.takeBackOne');
    return failFor(error, 'any_time_save_failed', 'action:assign.takeBackOne');
  }
  return { ok: true };
}
