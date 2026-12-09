'use server';

import { revalidatePath } from 'next/cache';
import { WorkoutDoc, duplicateWorkoutDoc, isProgramCopy, programCopyName } from '@caltracker/shared';
import { fail } from '@/lib/action-result';
import { workoutCheckCode } from '@/lib/action-errors';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { saveWorkout, type SaveWorkoutOutcome } from '../workouts/actions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHERE = 'action:planner.saveOnlyThisProgram';

export type OnlyThisProgramOutcome = (SaveWorkoutOutcome & { ok: false }) | { ok: true; id: string; name: string; days: number };

/**
 * The Planner's "Only this program": the edited workout goes to this program only. Every day of the program that uses
 * the workout moves to the program's own copy, "<name> (<program>)" (made with save_workout, every row a new id, as
 * "Just this day" does); the Library workout and every other program stay as they were. When the workout already is
 * this program's own copy and nothing else uses it, it is saved in place, so a second edit doesn't make a second copy.
 * Same save paths and permissions as the program page: save_workout and set_program_slot_workout (both check the
 * caller coaches the workspace), plus the workspace filter from requireCoach. If moving a day fails, the days already
 * moved go back and the copy is deleted.
 */
export async function saveOnlyThisProgram(input: { programId: string; doc: unknown }): Promise<OnlyThisProgramOutcome> {
  const { workspaceId } = await requireCoach();
  if (typeof input?.programId !== 'string' || !UUID.test(input.programId)) return fail('program_not_found', WHERE);
  const parsed = WorkoutDoc.safeParse(input.doc);
  if (!parsed.success) {
    return {
      ...fail('workout_fields_invalid', WHERE),
      issues: parsed.error.issues.map((i) => ({ path: i.path.filter((p): p is string | number => typeof p !== 'symbol'), message: i.message })),
    };
  }
  const doc = parsed.data;
  const supabase = await createServerSupabase();
  const [program, slots, current] = await Promise.all([
    supabase.from('programs').select('name').eq('id', input.programId).eq('workspace_id', workspaceId).maybeSingle(),
    supabase.from('program_workouts').select('id, program_id').eq('workout_id', doc.id).eq('workspace_id', workspaceId),
    supabase.from('workouts').select('name').eq('id', doc.id).eq('workspace_id', workspaceId).is('client_id', null).maybeSingle(),
  ]);
  if (program.error || slots.error || current.error) return fail('workout_save_failed', WHERE);
  if (!program.data) return fail('program_deleted', WHERE);
  if (!current.data) return fail('workout_not_in_library', WHERE);
  const here = slots.data.filter((s) => s.program_id === input.programId).map((s) => s.id);
  if (here.length === 0) return fail('program_day_gone', WHERE);

  // Already this program's own copy, used nowhere else (no other program, no invite plan): save it in place.
  const elsewhere = slots.data.length > here.length;
  if (!elsewhere && isProgramCopy(current.data.name, program.data.name)) {
    const invites = await supabase
      .from('client_invite_plan_items')
      .select('id', { count: 'exact', head: true })
      .eq('workout_id', doc.id)
      .eq('workspace_id', workspaceId);
    if (invites.error) return fail('workout_save_failed', WHERE);
    if ((invites.count ?? 0) === 0) {
      const saved = await saveWorkout({ ...doc, name: current.data.name });
      if (!saved.ok) return saved;
      revalidatePath(`/programs/${input.programId}`);
      return { ok: true, id: saved.id, name: current.data.name, days: here.length };
    }
  }

  const copy = duplicateWorkoutDoc(doc, () => crypto.randomUUID());
  copy.name = programCopyName(current.data.name, program.data.name);
  const { data: id, error } = await supabase.rpc('save_workout', { p_workspace_id: workspaceId, p_doc: copy });
  if (error) {
    if (error.code === '23514') return fail(workoutCheckCode(error.message), WHERE);
    return fail('workout_save_failed', WHERE);
  }
  const moved: string[] = [];
  for (const slotId of here) {
    const { data: ok, error: moveError } = await supabase.rpc('set_program_slot_workout', { p_slot_id: slotId, p_workout_id: id });
    if (moveError || !ok) {
      for (const back of moved) await supabase.rpc('set_program_slot_workout', { p_slot_id: back, p_workout_id: doc.id });
      await supabase.from('workouts').delete().eq('id', id).eq('workspace_id', workspaceId).is('client_id', null);
      return fail('workout_save_failed', WHERE);
    }
    moved.push(slotId);
  }
  revalidatePath('/workouts');
  revalidatePath(`/programs/${input.programId}`);
  return { ok: true, id, name: copy.name, days: moved.length };
}
