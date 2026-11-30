'use server';

import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// Pinned forms on Home (2026-11-28): pin, unpin and reorder the coach's own pins. The workspace comes from
// requireCoach(), never the browser; RLS (20261128000400_form_pins.sql) checks again that the pin is the caller's and
// the form is in a workspace he coaches. pin_form and set_form_pin_order run as the caller, so RLS applies to them too.
// No revalidatePath: the pages show the change themselves straight away (Home keeps its own order, Forms refreshes),
// so a tap doesn't re-render the whole Home.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
/** More than any workspace has forms; keeps one request small. */
const MAX_PINS = 200;

/**
 * Pins a form at place `at` (0 = top), or at the end; a form already pinned moves there. One call, so Undo of an unpin
 * puts the form back exactly where it was.
 */
export async function pinForm(templateId: string, at?: number): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!isUuid(templateId) || (at !== undefined && (!Number.isInteger(at) || at < 0 || at > MAX_PINS))) return fail('request_invalid', 'action:forms.pin');
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('pin_form', { p_workspace: workspaceId, p_template: templateId, ...(at !== undefined ? { p_at: at } : {}) });
  // 42501: the form isn't in this workspace (any more); 23503: it was deleted meanwhile.
  if (error) return failFor(error, error.code === '42501' || error.code === '23503' ? 'form_not_found' : 'form_pin_failed', 'action:forms.pin');
  return { ok: true };
}

export async function unpinForm(templateId: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId, userId } = await requireCoach();
  if (!isUuid(templateId)) return fail('request_invalid', 'action:forms.unpin');
  const supabase = await createServerSupabase();
  const { error } = await supabase.from('form_pins').delete().eq('workspace_id', workspaceId).eq('coach_id', userId).eq('template_id', templateId);
  if (error) return failFor(error, 'form_pin_failed', 'action:forms.unpin');
  return { ok: true };
}

/**
 * The coach's new order (template ids, first on top), saved in one statement. Only pins that exist move: an id
 * unpinned meanwhile (on another device) is not pinned again.
 */
export async function setPinOrder(ids: string[]): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  if (!Array.isArray(ids) || ids.length > MAX_PINS || !ids.every(isUuid) || new Set(ids).size !== ids.length) return fail('request_invalid', 'action:forms.pinOrder');
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('set_form_pin_order', { p_workspace: workspaceId, p_ids: ids });
  if (error) return failFor(error, 'form_pin_failed', 'action:forms.pinOrder');
  return { ok: true };
}
