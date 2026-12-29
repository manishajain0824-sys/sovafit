'use server';

import { fail, type ActionFailure } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// The client's Settings tab. requireCoach() first, and the workspace comes from it, never from the browser. RLS does the
// real checking (client_settings, 20261129100000_workout_swap.sql): only a coach of the workspace writes, and only for a
// current client (42501 otherwise).

export type WorkoutSwapOutcome = { ok: true; on: boolean } | ActionFailure;
export type WorkoutSwapAllOutcome = { ok: true; on: boolean; clients: number } | ActionFailure;

/**
 * "Apply to all clients…": swapping on or off for every current client of the coach's workspace, and with `newClients`
 * for clients who join later too (set_workout_swap_for_all checks the caller coaches the workspace).
 */
export async function setWorkoutSwapForAll(on: boolean, newClients: boolean): Promise<WorkoutSwapAllOutcome> {
  const { workspaceId } = await requireCoach();
  const where = 'action:clients.setWorkoutSwapForAll';
  if (typeof on !== 'boolean' || typeof newClients !== 'boolean') return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('set_workout_swap_for_all', { p_workspace: workspaceId, p_on: on, p_new_clients: newClients });
  if (error) return fail('client_swap_save_failed', where);
  return { ok: true, on, clients: data };
}

/** How many current clients the coach's workspace has (the "Apply to N clients" button). */
export async function countWorkspaceClients(): Promise<number> {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const { count, error } = await supabase
    .from('workspace_members')
    .select('user_id', { count: 'exact' })
    .limit(1)
    .eq('workspace_id', workspaceId)
    .eq('role', 'client');
  if (error) throw new Error(`Could not count clients: ${error.message}`);
  return count ?? 0;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * "Client can swap workouts" on or off, saved at once. The client's app reads it the
 * next time it opens (or comes back into view).
 */
export async function setClientWorkoutSwap(clientId: string, on: boolean): Promise<WorkoutSwapOutcome> {
  const { workspaceId } = await requireCoach();
  if (typeof clientId !== 'string' || !UUID.test(clientId) || typeof on !== 'boolean') {
    return fail('request_invalid', 'action:clients.setClientWorkoutSwap');
  }
  const supabase = await createServerSupabase();
  const where = 'action:clients.setClientWorkoutSwap';
  const refused = (code: string | undefined) => fail(code === '42501' ? 'records_client_removed' : 'client_swap_save_failed', where);
  // Update, else add the row. Not an upsert: the API's upsert also sets the key columns, which nobody may update.
  const update = () =>
    supabase
      .from('client_settings')
      .update({ allow_workout_swap: on })
      .eq('workspace_id', workspaceId)
      .eq('user_id', clientId)
      .select('allow_workout_swap');
  const updated = await update();
  if (updated.error) return refused(updated.error.code);
  if (updated.data[0]) return { ok: true, on: updated.data[0].allow_workout_swap };
  const added = await supabase
    .from('client_settings')
    .insert({ workspace_id: workspaceId, user_id: clientId, allow_workout_swap: on })
    .select('allow_workout_swap')
    .single();
  if (!added.error) return { ok: true, on: added.data.allow_workout_swap };
  // Another tab added it a moment ago: update that one.
  if (added.error.code === '23505') {
    const again = await update();
    if (!again.error && again.data[0]) return { ok: true, on: again.data[0].allow_workout_swap };
    return refused(again.error?.code);
  }
  return refused(added.error.code);
}
