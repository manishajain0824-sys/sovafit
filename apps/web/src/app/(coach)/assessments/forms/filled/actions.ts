'use server';

import { revalidatePath } from 'next/cache';
import { parseFormAnswer, type Database } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// Filling a form in himself (boards QN9–QN10): the coach starts a form for a client or for someone who isn't one yet
// (saved Not linked under their name), answers it as he goes (every tap saves), marks it complete, and later adds a
// Not linked one to a client (with Undo). Workspace from requireCoach(); RLS and the triggers of
// 20261121011000_forms.sql check the rest. Answers are health data: they never go into errors or analytics.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUESTION = /^[A-Za-z0-9_-]{1,40}$/;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const refresh = () => {
  revalidatePath('/assessments/forms');
  revalidatePath('/clients/[clientId]', 'layout');
};

type Insert = Database['public']['Tables']['client_forms']['Insert'];

/** Start filling in a template: for a current client, or for a person by name (Not linked). Returns the form id. */
export async function startFilledForm(
  templateId: string,
  who: { clientId: string } | { personName: string },
): Promise<{ ok: true; id: string } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(templateId) || typeof who !== 'object' || who === null) return fail('request_invalid', 'action:forms.fill.start');
  if ('personName' in who && typeof who.personName !== 'string') return fail('form_person_name', 'action:forms.fill.start');
  if ('clientId' in who && typeof who.clientId !== 'string') return fail('form_pick_person', 'action:forms.fill.start');
  const person = 'personName' in who ? who.personName.trim().replace(/\s+/g, ' ') : null;
  if ('clientId' in who ? !isUuid(who.clientId) : !person || person.length > 80)
    return fail('clientId' in who ? 'form_pick_person' : 'form_person_name', 'action:forms.fill.start');
  const supabase = await createServerSupabase();
  const row = { workspace_id: workspaceId, filled_by: 'coach', template_id: templateId, ...('clientId' in who ? { client_id: who.clientId } : { person_name: person }) };
  const { data, error } = await supabase
    .from('client_forms')
    .insert(row as unknown as Insert)
    .select('id')
    .single();
  if (error) return failFor(error, error.code === '42501' ? 'form_client_removed' : 'form_save_failed', 'action:forms.fill.start');
  refresh();
  return { ok: true, id: data.id };
}

/** One answer, saved on each tap (an empty one clears it). */
export async function saveFilledAnswer(formId: string, questionId: string, value: unknown): Promise<{ ok: true } | ActionFailure> {
  await requireCoach();
  const answer = parseFormAnswer(value);
  if (!isUuid(formId) || typeof questionId !== 'string' || !QUESTION.test(questionId) || !answer) return fail('request_invalid', 'action:forms.fill.answer');
  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from('client_form_answers')
    .upsert({ form_id: formId, question_id: questionId, value: answer } as unknown as Database['public']['Tables']['client_form_answers']['Insert'], {
      onConflict: 'form_id,question_id',
    });
  if (error) return failFor(error, error.code === '42501' ? 'form_locked' : 'form_save_failed', 'action:forms.fill.answer');
  return { ok: true };
}

/** Sections done so far ("2 of 4" in the Filled list). */
export async function setFilledProgress(formId: string, progress: number): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(formId) || !Number.isInteger(progress) || progress < 0 || progress > 12) return fail('request_invalid', 'action:forms.fill.progress');
  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from('client_forms')
    .update({ progress })
    .eq('workspace_id', workspaceId)
    .eq('id', formId)
    .lt('progress', progress);
  if (error) return failFor(error, 'form_save_failed', 'action:forms.fill.progress');
  return { ok: true };
}

/** Mark complete: the form locks (blanks allowed; the page asked first). */
export async function completeFilledForm(formId: string): Promise<{ ok: true; clientId: string | null } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(formId)) return fail('request_invalid', 'action:forms.fill.complete');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('client_forms')
    .update({ status: 'submitted' })
    .eq('workspace_id', workspaceId)
    .eq('id', formId)
    .eq('filled_by', 'coach')
    .select('client_id');
  if (error) return failFor(error, error.code === '42501' ? 'form_locked' : 'form_save_failed', 'action:forms.fill.complete');
  if (data.length === 0) return fail('form_not_found', 'action:forms.fill.complete');
  refresh();
  return { ok: true, clientId: data[0]!.client_id };
}

/** Add to client (QN10): a Not linked form moves to the client's Forms tab. */
export async function addFormToClient(formId: string, clientId: string): Promise<{ ok: true } | ActionFailure> {
  await requireCoach();
  if (!isUuid(formId) || !isUuid(clientId)) return fail('request_invalid', 'action:forms.fill.attach');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('attach_client_form', { p_form: formId, p_client: clientId });
  if (error) return failFor(error, error.code === '42501' ? 'form_client_removed' : 'form_save_failed', 'action:forms.fill.attach');
  if (!data) return fail('form_not_found', 'action:forms.fill.attach');
  refresh();
  return { ok: true };
}

/** Undo of Add to client: back to Assessments › Forms › Filled. */
export async function undoAddFormToClient(formId: string): Promise<{ ok: true } | ActionFailure> {
  await requireCoach();
  if (!isUuid(formId)) return fail('request_invalid', 'action:forms.fill.detach');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('detach_client_form', { p_form: formId });
  if (error || !data) return fail('form_save_failed', 'action:forms.fill.detach');
  refresh();
  return { ok: true };
}

/** Delete… from the Filled list (a Not linked form, or one still in progress). */
export async function deleteFilledForm(formId: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(formId)) return fail('request_invalid', 'action:forms.fill.delete');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from('client_forms').delete().eq('workspace_id', workspaceId).eq('filled_by', 'coach').eq('id', formId).select('id');
  if (error) return failFor(error, 'form_delete_failed', 'action:forms.fill.delete');
  if (data.length === 0) return fail('form_locked', 'action:forms.fill.delete');
  refresh();
  return { ok: true };
}

/**
 * Discard (✕ › Leave this form? › Discard form): a form the coach is filling in goes, with its answers, as if never
 * started. Only while not submitted (a complete form is locked); the page calls this once its Undo toast is done.
 */
export async function discardFilledForm(formId: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(formId)) return fail('request_invalid', 'action:forms.fill.discard');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('client_forms')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('filled_by', 'coach')
    .neq('status', 'submitted')
    .eq('id', formId)
    .select('id');
  if (error) return failFor(error, 'form_discard_failed', 'action:forms.fill.discard');
  if (data.length === 0) return fail('form_locked', 'action:forms.fill.discard');
  refresh();
  return { ok: true };
}

export type FormClientChoice = { id: string; firstName: string; lastName: string; joinedAt: string };

/** The workspace's current clients by name, with when they joined ("Client since Sep"), for the two pickers. */
export async function formClientChoices(): Promise<FormClientChoice[]> {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const members = await supabase.from('workspace_members').select('user_id, created_at').eq('workspace_id', workspaceId).eq('role', 'client');
  if (members.error) throw new Error(`Could not load clients: ${members.error.message}`);
  if (members.data.length === 0) return [];
  const profiles = await supabase.from('profiles').select('id, first_name, last_name, full_name').in('id', members.data.map((m) => m.user_id));
  if (profiles.error) throw new Error(`Could not load client names: ${profiles.error.message}`);
  const joined = new Map(members.data.map((m) => [m.user_id, m.created_at]));
  return profiles.data
    .map((p) => {
      const [first, ...rest] = (p.full_name ?? '').trim().split(/\s+/);
      return {
        id: p.id,
        firstName: p.first_name?.trim() || first || 'Client',
        lastName: p.last_name?.trim() || rest.join(' '),
        joinedAt: joined.get(p.id) ?? '',
      };
    })
    .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
}

/** Detach: a form the coach filled in goes back to Assessments › Forms › Filled at any time (it was the wrong person). */
export async function detachFilledForm(formId: string): Promise<{ ok: true } | ActionFailure> {
  await requireCoach();
  if (!isUuid(formId)) return fail('request_invalid', 'action:forms.fill.detachLater');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('detach_client_form', { p_form: formId });
  if (error) return failFor(error, 'form_detach_failed', 'action:forms.fill.detachLater');
  if (!data) return fail('form_not_found', 'action:forms.fill.detachLater');
  refresh();
  return { ok: true };
}
