'use server';

import { WorkoutDoc, exercisesWithoutValues, fillEmptySets, markClientPicks, withWeightBasis } from '@caltracker/shared';
import type { BlankExercise } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { loadWorkoutDoc } from '@/lib/workouts';

// Board WB2 on Assign: before a library workout or a program goes onto a client's calendar, the same rules as the
// builder's Save. An exercise with no values at all is asked about once (all of them listed); the coach adds values
// (in the builder) or marks them "Client picks". Then blank sets under a filled one fill from the nearest filled set
// above, saved to the library workout itself (so every client, and later assigns, get the numbers), and the count
// comes back for the toast. Everything runs under the coach's session (RLS) and save_workout's own checks.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AssignSource = { kind: 'workout' | 'program'; id: string };
/** A blank exercise, named with its workout in a program ("Pull Day · Lat Pulldown"). */
export type AssignBlank = BlankExercise & { workoutId: string };
/**
 * `filled`: blank sets filled; `note`: what the Assign confirmation says about it, since the fill changes the library
 * (or program) workout itself, "Filled empty sets in Pull Day (library) · updates live-synced copies"; null when none.
 */
export type PrepareOutcome = { ok: true; ask: AssignBlank[] } | { ok: true; ask: null; filled: number; note: string | null } | ActionFailure;

/**
 * `clientPicks`: null to ask first (blank exercises come back in `ask`, nothing is changed), or the ids of the
 * exercises the coach marked "Client picks" (then nothing is asked; any other blank exercise stays as it is).
 */
export async function prepareAssignSource(source: AssignSource, clientPicks: readonly string[] | null): Promise<PrepareOutcome> {
  const { workspaceId } = await requireCoach();
  if (typeof source?.id !== 'string' || !UUID.test(source.id) || (source.kind !== 'workout' && source.kind !== 'program')) {
    return fail('request_invalid', 'action:assign.prepareAssignSource');
  }
  if (clientPicks !== null && (!Array.isArray(clientPicks) || clientPicks.length > 200 || !clientPicks.every((id) => typeof id === 'string' && UUID.test(id)))) {
    return fail('request_invalid', 'action:assign.prepareAssignSource');
  }
  const supabase = await createServerSupabase();

  let ids: string[] = [source.id];
  if (source.kind === 'program') {
    const { data, error } = await supabase
      .from('program_workouts')
      .select('workout_id')
      .eq('program_id', source.id)
      .eq('workspace_id', workspaceId)
      .order('week')
      .order('day')
      .order('position');
    if (error) return failFor(error, 'assign_save_failed', 'action:assign.prepareAssignSource');
    ids = [...new Set(data.map((r) => r.workout_id))];
  }

  const docs: WorkoutDoc[] = [];
  for (const id of ids) {
    const loaded = await loadWorkoutDoc(supabase, id).catch(() => null);
    // A library workout only: never a client's own workout.
    if (loaded && loaded.clientId === null) docs.push(loaded.doc);
  }

  if (clientPicks === null) {
    const many = docs.length > 1;
    const ask = docs.flatMap((d) =>
      exercisesWithoutValues(d).map((b) => ({ ...b, workoutId: d.id, name: many ? `${d.name} · ${b.name}` : b.name })),
    );
    if (ask.length > 0) return { ok: true, ask };
  }

  let filled = 0;
  const changed: string[] = [];
  for (const doc of docs) {
    const marked = clientPicks ? markClientPicks(doc, clientPicks) : doc;
    const result = fillEmptySets(marked);
    if (result.filled === 0 && JSON.stringify(marked) === JSON.stringify(doc)) continue;
    const parsed = WorkoutDoc.safeParse(withWeightBasis(result.doc));
    // A workout that doesn't read as valid any more is assigned as it is (never blocks the assign).
    if (!parsed.success) continue;
    const { error } = await supabase.rpc('save_workout', { p_workspace_id: workspaceId, p_doc: { ...parsed.data, rememberChoices: false } });
    if (error) return failFor(error, 'assign_save_failed', 'action:assign.prepareAssignSource');
    filled += result.filled;
    if (result.filled > 0) changed.push(doc.name);
  }
  const where = source.kind === 'program' ? 'program' : 'library';
  const note = changed.length > 0 ? `Filled empty sets in ${changed.join(', ')} (${where}) · updates live-synced copies` : null;
  return { ok: true, ask: null, filled, note };
}
