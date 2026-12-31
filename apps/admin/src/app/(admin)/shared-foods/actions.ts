'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/admin';
import { adminErrorMessage, GENERIC_ERROR, UUID, type ActionResult } from '@/lib/actions-shared';
import { fixFields } from '@/lib/shared-foods';
import { createServerSupabase } from '@/lib/supabase/server';

const DONE = { approve: 'Shared with everyone', fix: 'Fixed and shared', delete: 'Deleted. Nobody else sees it' } as const;

/** Approve, fix (the dialog's name and numbers) or delete a food in the queue. The database checks the role and the rules again. */
export async function decideSharedFood(kind: string, id: string, action: string, form?: FormData): Promise<ActionResult> {
  await requireAdmin('support');
  if ((kind !== 'held' && kind !== 'hidden') || typeof id !== 'string' || !UUID.test(id)) return { ok: false, error: GENERIC_ERROR };
  if (action !== 'approve' && action !== 'fix' && action !== 'delete') return { ok: false, error: GENERIC_ERROR };
  const fix = action === 'fix' ? fixFields(form instanceof FormData ? form : new FormData()) : null;
  if (fix && !fix.ok) return fix;
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('admin_decide_community_food', { p_kind: kind, p_id: id, p_action: action, ...(fix ? { p_food: fix.food } : {}) });
  revalidatePath('/shared-foods');
  if (error) return { ok: false, error: adminErrorMessage(error) };
  return { ok: true, message: DONE[action] };
}
