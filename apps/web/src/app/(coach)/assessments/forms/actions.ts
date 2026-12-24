'use server';

import { revalidatePath } from 'next/cache';
import { FORM_NAME_MAX, formCopyName, emptyForm, helpLinesLost, parseFormDoc } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// Assessments › Forms (QN1–QN4): create, autosave, duplicate and delete a questionnaire template. The workspace comes
// from requireCoach(), never the browser; RLS (20261121011000_forms.sql) checks again that the caller coaches it.
// Forms already sent keep their own frozen copy, so nothing here can change one.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

const cleanName = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const n = v.trim().replace(/\s+/g, ' ');
  return n.length >= 1 && n.length <= FORM_NAME_MAX ? n : null;
};

/** A new blank form ("Untitled form", one empty section), or a copy of one ("… copy"). Returns the new id. */
export async function createForm(copyOf?: string): Promise<{ ok: true; id: string } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  let name = 'Untitled form';
  let doc: unknown = emptyForm();
  if (copyOf !== undefined) {
    if (!isUuid(copyOf)) return fail('form_invalid', 'action:forms.create');
    const { data, error } = await supabase.from('form_templates').select('name, doc').eq('workspace_id', workspaceId).eq('id', copyOf).maybeSingle();
    if (error) return failFor(error, 'form_save_failed', 'action:forms.create');
    if (!data) return fail('form_not_found', 'action:forms.create');
    name = formCopyName(data.name);
    doc = data.doc;
  }
  const { data, error } = await supabase
    .from('form_templates')
    .insert({ workspace_id: workspaceId, name, doc: doc as never })
    .select('id')
    .single();
  if (error) return failFor(error, 'form_save_failed', 'action:forms.create');
  revalidatePath('/assessments/forms');
  return { ok: true, id: data.id };
}

/**
 * The builder's autosave: the whole name and document, checked against the shared schema. `expected` is the save
 * time the page last saw: if the form changed since (another tab, or another coach of the workspace), nothing is
 * written and the page says "Changed elsewhere · Reload" instead of overwriting it. `retry` marks the page's own
 * retries of a failed save, which are not reported again (one report per failure, not per try).
 */
export async function saveForm(
  id: string,
  input: { name: unknown; doc: unknown },
  opts: { expected?: string; retry?: boolean } = {},
): Promise<{ ok: true; savedAt: string } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const name = cleanName(input?.name);
  const doc = parseFormDoc(input?.doc);
  // The parse drops a bad help line (lenient for readers); a save refuses it instead of saying "Saved" without it.
  if (!isUuid(id) || !name || !doc || helpLinesLost(input?.doc)) return fail('form_invalid', 'action:forms.save');
  const quietFail = (code: 'form_save_failed'): ActionFailure => (opts.retry ? { ok: false, code } : fail(code, 'action:forms.save'));
  const supabase = await createServerSupabase();
  let update = supabase.from('form_templates').update({ name, doc: doc as never }).eq('id', id).eq('workspace_id', workspaceId);
  if (typeof opts.expected === 'string') update = update.eq('updated_at', opts.expected);
  const { data, error } = await update.select('updated_at');
  if (error) return error.code === '23514' ? fail('form_invalid', 'action:forms.save') : quietFail('form_save_failed');
  if (data.length === 0) {
    const still = await supabase.from('form_templates').select('id').eq('id', id).eq('workspace_id', workspaceId).maybeSingle();
    if (still.error) return quietFail('form_save_failed');
    return fail(still.data ? 'form_changed_elsewhere' : 'form_not_found', 'action:forms.save');
  }
  revalidatePath('/assessments/forms');
  return { ok: true, savedAt: data[0]!.updated_at };
}

export async function deleteForm(id: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(id)) return fail('form_invalid', 'action:forms.delete');
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from('form_templates').delete().eq('id', id).eq('workspace_id', workspaceId).select('id');
  if (error) return failFor(error, 'form_delete_failed', 'action:forms.delete');
  if (data.length === 0) return fail('form_not_found', 'action:forms.delete');
  revalidatePath('/assessments/forms');
  return { ok: true };
}
