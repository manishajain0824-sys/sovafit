'use server';

import { revalidatePath } from 'next/cache';
import { fail, type ActionFailure } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// Pinned forms on Home (2026-11-28): pin, unpin and reorder the coach's own pins. The workspace and the coach come
// from requireCoach(), never the browser; RLS (20261128000100_form_pins.sql) checks again that the pin is his and the
// form is in a workspace he coaches.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
/** More than any workspace has forms; keeps one request small. */
const MAX_PINS = 50;

const refresh = () => {
  revalidatePath('/home');
  revalidatePath('/assessments/forms');
};

/** Pins a form at the end of the coach's list. Pinning one that is already pinned is fine (nothing changes). */
export async function pinForm(templateId: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId, userId } = await requireCoach();
  if (!isUuid(templateId)) return fail('request_invalid', 'action:forms.pin');
  const supabase = await createServerSupabase();
  const last = await supabase
    .from('form_pins')
    .select('position')
    .eq('workspace_id', workspaceId)
    .eq('coach_id', userId)
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last.error) return fail('form_pin_failed', 'action:forms.pin');
  const { error } = await supabase.from('form_pins').insert({ workspace_id: workspaceId, template_id: templateId, position: (last.data?.position ?? -1) + 1 });
  // 23505: already pinned (another tab). 42501: the form isn't in this workspace any more (deleted, say).
  if (error && error.code !== '23505') return fail(error.code === '42501' || error.code === '23503' ? 'form_not_found' : 'form_pin_failed', 'action:forms.pin');
  refresh();
  return { ok: true };
}

export async function unpinForm(templateId: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId, userId } = await requireCoach();
  if (!isUuid(templateId)) return fail('request_invalid', 'action:forms.unpin');
  const supabase = await createServerSupabase();
  const { error } = await supabase.from('form_pins').delete().eq('workspace_id', workspaceId).eq('coach_id', userId).eq('template_id', templateId);
  if (error) return fail('form_pin_failed', 'action:forms.unpin');
  refresh();
  return { ok: true };
}

/**
 * The coach's new order (template ids, first on top). Only pins that exist move: an id unpinned meanwhile (on another
 * device) is not pinned again.
 */
export async function setPinOrder(ids: string[]): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId, userId } = await requireCoach();
  if (!Array.isArray(ids) || ids.length > MAX_PINS || !ids.every(isUuid) || new Set(ids).size !== ids.length) return fail('request_invalid', 'action:forms.pinOrder');
  const supabase = await createServerSupabase();
  const results = await Promise.all(
    ids.map((id, position) => supabase.from('form_pins').update({ position }).eq('workspace_id', workspaceId).eq('coach_id', userId).eq('template_id', id)),
  );
  if (results.some((r) => r.error)) return fail('form_pin_failed', 'action:forms.pinOrder');
  refresh();
  return { ok: true };
}
