'use server';

import { revalidatePath } from 'next/cache';
import { FORM_NOTE_MAX, type Database, type ErrorCode } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// The client's Forms tab (boards QN5, QN8): send a form, Undo / Cancel it before it's done, Remind, Send again, and
// mark a submitted one as read. The workspace comes from requireCoach(), never the browser. RLS and the table's
// triggers (20261121011000_forms.sql) do the real checks: a coach of the workspace, a current client, and nothing
// changes once a form is submitted. The client's push is queued by the database (15 s late, so Undo takes it back).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
/**
 * What the coach may insert. The generated row type also asks for the copy, name, version and status, but the
 * insert trigger always sets those (and the column grants refuse them), so the insert is typed by hand.
 */
type FormInsert = { workspace_id: string; client_id: string; note: string } & ({ template_id: string } | { source_form_id: string });
const insertable = (row: FormInsert) => row as unknown as Database['public']['Tables']['client_forms']['Insert'];
const refresh = () => {
  revalidatePath('/clients/[clientId]', 'layout');
  revalidatePath('/home');
};

function sendFailure(code: string | undefined): ErrorCode {
  if (code === '42501') return 'form_client_removed';
  if (code === '22023') return 'form_not_found';
  return 'form_send_failed';
}

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;

/** Inserts a form; a clash on the version (two "Send again" at once: 23505) tries once more with the next number. */
async function insertForm(supabase: Supabase, row: FormInsert) {
  const once = () => supabase.from('client_forms').insert(insertable(row)).select('id').single();
  const first = await once();
  return first.error?.code === '23505' ? once() : first;
}

/** Send a template to a client, with an optional note. Returns the new form's id (for Undo). */
export async function sendForm(clientId: string, templateId: string, note: unknown): Promise<{ ok: true; id: string } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(clientId)) return fail('request_invalid', 'action:forms.send');
  if (!isUuid(templateId)) return fail('form_pick_one', 'action:forms.send');
  const text = typeof note === 'string' ? note.trim() : '';
  if (text.length > FORM_NOTE_MAX) return fail('form_invalid', 'action:forms.send');
  const supabase = await createServerSupabase();
  const { data, error } = await insertForm(supabase, { workspace_id: workspaceId, client_id: clientId, template_id: templateId, note: text });
  if (error) return failFor(error, sendFailure(error.code), 'action:forms.send');
  refresh();
  return { ok: true, id: data.id };
}

/** Send again: the next version of a form, from its template if it still exists, else from the earlier copy. */
export async function sendFormAgain(formId: string): Promise<{ ok: true; id: string } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(formId)) return fail('request_invalid', 'action:forms.sendAgain');
  const supabase = await createServerSupabase();
  const { data: src, error: readError } = await supabase
    .from('client_forms')
    .select('client_id, template_id, note')
    .eq('workspace_id', workspaceId)
    .eq('id', formId)
    .maybeSingle();
  if (readError) return fail('form_send_failed', 'action:forms.sendAgain');
  if (!src?.client_id) return fail('form_not_found', 'action:forms.sendAgain');
  const { data, error } = await insertForm(supabase, {
    workspace_id: workspaceId,
    client_id: src.client_id,
    ...(src.template_id ? { template_id: src.template_id } : { source_form_id: formId }),
    note: src.note,
  });
  if (error) return failFor(error, sendFailure(error.code), 'action:forms.sendAgain');
  refresh();
  return { ok: true, id: data.id };
}

/** Undo (right after sending) and Cancel… (while waiting): the form is deleted, with any push still waiting. */
export async function cancelForm(formId: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(formId)) return fail('request_invalid', 'action:forms.cancel');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from('client_forms').delete().eq('workspace_id', workspaceId).eq('id', formId).select('id');
  if (error) return failFor(error, 'form_delete_failed', 'action:forms.cancel');
  // Nothing deleted: already submitted (locked) or gone.
  if (data.length === 0) return fail('form_locked', 'action:forms.cancel');
  refresh();
  return { ok: true };
}

/** Remind: one more push to the client (at most every 10 minutes). */
export async function remindForm(formId: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(formId)) return fail('request_invalid', 'action:forms.remind');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('client_forms')
    .update({ reminded_at: new Date().toISOString() })
    .eq('workspace_id', workspaceId)
    .eq('id', formId)
    .select('id');
  if (error) {
    if (error.code === '22023') return fail('form_remind_soon', 'action:forms.remind');
    if (error.code === '42501') return fail('form_locked', 'action:forms.remind');
    return fail('form_remind_failed', 'action:forms.remind');
  }
  if (data.length === 0) return fail('form_not_found', 'action:forms.remind');
  refresh();
  return { ok: true };
}

/** Opening a submitted form's answers marks it read: it leaves Needs attention. Quietly does nothing otherwise. */
export async function markFormReviewed(formId: string): Promise<void> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(formId)) return;
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from('client_forms')
    .update({ reviewed_at: new Date().toISOString() })
    .eq('workspace_id', workspaceId)
    .eq('id', formId)
    .eq('status', 'submitted')
    .is('reviewed_at', null)
    .select('id');
  if (data && data.length > 0) revalidatePath('/home');
}
