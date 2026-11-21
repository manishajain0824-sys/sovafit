import { TASK_SELECT, rowToTask, type ClientTask, type Database, type IsoDate } from '@caltracker/shared';
import { supabase } from './supabase';

// The client's coach-assigned tasks (boards TK3, TK4). RLS lets a client read only their own tasks while they are a
// current client, add a completion to their own task (task and occurrence only; the server fills in the rest) and
// delete their own completion (Undo). They can never change a task.

/** The client's tasks in the workspace the app is signed into, with their completions. Throws when they can't be read. */
export async function fetchMyTasks(userId: string, workspaceId: string): Promise<ClientTask[]> {
  const { data, error } = await supabase
    .from('client_tasks')
    .select(TASK_SELECT)
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .order('created_at')
    .limit(500);
  if (error) throw new Error(error.message);
  return data.map(rowToTask);
}

/** Ticks a task done for one occurrence (null for a one-off). Already done counts as done. */
export async function completeTask(taskId: string, occurredOn: IsoDate | null): Promise<void> {
  // workspace_id and client_id come from the task (a database trigger); the client may not set them, though the
  // generated types list them as required.
  const row = { task_id: taskId, occurred_on: occurredOn } as Database['public']['Tables']['client_task_completions']['Insert'];
  const { error } = await supabase.from('client_task_completions').insert(row);
  if (error && error.code !== '23505') throw new Error(error.message);
}

/** Undoes a tick: removes the client's completion of that occurrence. */
export async function uncompleteTask(taskId: string, occurredOn: IsoDate | null): Promise<void> {
  const base = supabase.from('client_task_completions').delete().eq('task_id', taskId);
  const { error } = await (occurredOn === null ? base.is('occurred_on', null) : base.eq('occurred_on', occurredOn));
  if (error) throw new Error(error.message);
}
