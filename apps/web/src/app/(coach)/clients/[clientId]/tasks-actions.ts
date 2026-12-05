'use server';

import { revalidatePath } from 'next/cache';
import {
  TASK_MAX_CLIENTS,
  TASK_SELECT,
  addDays,
  completionFor,
  completionToUndo,
  localToday,
  rowToTask,
  splitFullName,
  validateTask,
  type Database,
  type ErrorCode,
  type TaskInput,
} from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// Coach-assigned tasks on the client Overview (boards TK1, TK2). Every action starts with requireCoach() and takes the
// workspace from it, never from the browser. RLS does the real checking: only a coach of the workspace writes, and
// only for a current client (a removed client's tasks are read-only).

export type TaskOutcome = { ok: true } | ActionFailure;
export type TaskClientChoice = { id: string; firstName: string; lastName: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const refresh = () => revalidatePath('/clients/[clientId]', 'layout');
/** 42501: RLS refused, which here means the person is no longer a current client. */
const refusal = (code: string | undefined): ErrorCode => (code === '42501' ? 'task_client_removed' : 'task_save_failed');

/** The coach's local today as the browser sent it: any date that is today somewhere on Earth (UTC ±1 day). */
function checkToday(today: unknown): string | null {
  if (typeof today !== 'string' || !DATE.test(today)) return null;
  const utc = localToday('UTC');
  return today >= addDays(utc, -1) && today <= addDays(utc, 1) ? today : null;
}

function checkInput(input: unknown, today: string) {
  if (typeof input !== 'object' || input === null) return null;
  const i = input as Partial<Record<keyof TaskInput, unknown>>;
  const checked = validateTask(
    {
      title: typeof i.title === 'string' ? i.title : '',
      note: typeof i.note === 'string' ? i.note : '',
      dueOn: typeof i.dueOn === 'string' ? i.dueOn : null,
      repeat: typeof i.repeat === 'string' ? i.repeat : '',
      ...(typeof i.kind === 'string' ? { kind: i.kind } : {}),
    },
    today,
  );
  return checked.ok ? checked.value : null;
}

/** "+ Client": the workspace's current clients, by name, for the multi-client picker. */
export async function taskClientChoices(): Promise<TaskClientChoice[]> {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const members = await supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client');
  if (members.error) throw new Error(`Could not load clients: ${members.error.message}`);
  const ids = members.data.map((m) => m.user_id);
  if (ids.length === 0) return [];
  const profiles = await supabase.from('profiles').select('id, first_name, last_name, full_name').in('id', ids);
  if (profiles.error) throw new Error(`Could not load client names: ${profiles.error.message}`);
  return profiles.data
    .map((p) => {
      const split = splitFullName(p.full_name ?? '');
      return { id: p.id, firstName: p.first_name?.trim() || split.firstName || 'Client', lastName: p.last_name?.trim() || split.lastName };
    })
    .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
}

/** "Assign task": the same task for one or more clients (each gets their own copy). */
export async function createTasks(clientIds: string[], input: TaskInput, today: string): Promise<TaskOutcome> {
  const { workspaceId } = await requireCoach();
  const day = checkToday(today);
  if (!day || !Array.isArray(clientIds) || clientIds.length === 0 || clientIds.length > TASK_MAX_CLIENTS || !clientIds.every((id) => typeof id === 'string' && UUID.test(id))) {
    return fail('request_invalid', 'action:tasks.create');
  }
  const value = checkInput(input, day);
  if (!value) return fail('field_format', 'action:tasks.create');
  const supabase = await createServerSupabase();
  const rows = [...new Set(clientIds)].map((client_id) => ({ workspace_id: workspaceId, client_id, ...value }));
  // One insert: all the clients get it, or (one of them removed meanwhile) none do.
  const { error } = await supabase.from('client_tasks').insert(rows);
  if (error) return failFor(error, refusal(error.code), 'action:tasks.create');
  refresh();
  return { ok: true };
}

export async function updateTask(taskId: string, input: TaskInput, today: string): Promise<TaskOutcome> {
  const { workspaceId } = await requireCoach();
  const day = checkToday(today);
  if (!UUID.test(taskId) || !day) return fail('request_invalid', 'action:tasks.update');
  const value = checkInput(input, day);
  if (!value) return fail('field_format', 'action:tasks.update');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from('client_tasks').update(value).eq('id', taskId).eq('workspace_id', workspaceId).select('id');
  if (error) return failFor(error, refusal(error.code), 'action:tasks.update');
  if (data.length === 0) return fail('task_gone', 'action:tasks.update');
  refresh();
  return { ok: true };
}

export async function deleteTask(taskId: string): Promise<TaskOutcome> {
  const { workspaceId } = await requireCoach();
  if (!UUID.test(taskId)) return fail('request_invalid', 'action:tasks.delete');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from('client_tasks').delete().eq('id', taskId).eq('workspace_id', workspaceId).select('id');
  if (error) return failFor(error, 'task_delete_failed', 'action:tasks.delete');
  if (data.length === 0) return fail('task_gone', 'action:tasks.delete');
  refresh();
  return { ok: true };
}

/**
 * "Mark done" from the ⋯ menu (for the client, e.g. they said so in person), or its undo. For a repeating task it is
 * the occurrence that is current on the coach's today.
 */
export async function setTaskDone(taskId: string, done: boolean, today: string): Promise<TaskOutcome> {
  const { workspaceId } = await requireCoach();
  const day = checkToday(today);
  if (!UUID.test(taskId) || typeof done !== 'boolean' || !day) return fail('request_invalid', 'action:tasks.done');
  const supabase = await createServerSupabase();
  const read = await supabase.from('client_tasks').select(TASK_SELECT).eq('id', taskId).eq('workspace_id', workspaceId).maybeSingle();
  if (read.error) return failFor(read.error, 'task_save_failed', 'action:tasks.done');
  if (!read.data) return fail('task_gone', 'action:tasks.done');
  const task = rowToTask(read.data);
  if (done) {
    const add = completionFor(task, day);
    if (!add) return { ok: true }; // already done (or not started): nothing to add
    // workspace_id and client_id are filled in from the task by the database (client_task_completion_fill), and the
    // caller may not set them; the generated types still list them as required.
    const row = { task_id: task.id, occurred_on: add.occurredOn } as Database['public']['Tables']['client_task_completions']['Insert'];
    const { error } = await supabase.from('client_task_completions').insert(row);
    if (error && error.code !== '23505') return fail(refusal(error.code), 'action:tasks.done');
  } else {
    const undo = completionToUndo(task, day);
    if (!undo) return { ok: true };
    let del = supabase.from('client_task_completions').delete().eq('task_id', task.id);
    del = undo.occurredOn === null ? del.is('occurred_on', null) : del.eq('occurred_on', undo.occurredOn);
    const { error } = await del;
    if (error) return failFor(error, refusal(error.code), 'action:tasks.done');
  }
  refresh();
  return { ok: true };
}
