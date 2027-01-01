'use server';

import { revalidatePath } from 'next/cache';
import { AdminCoachRequest } from '@caltracker/shared';
import { requireAdmin } from '@/lib/admin';
import { adminErrorMessage, GENERIC_ERROR, UUID, type ActionResult } from '@/lib/actions-shared';
import { deletedMessage, invokeAdminCoach, type DeletePreview } from '@/lib/admin-coach';
import { isSubscriptionRow, type BillingListRow } from '@/lib/billing-list';
import { ensureFreshCode } from '@/lib/admin-security/verify';
import { sovaWords } from '@/lib/sova';
import { createServerSupabase } from '@/lib/supabase/server';

/** Add coach: a new account (they get a set-password email), their workspace and the owner membership. */
export async function addCoach(input: {
  firstName: string;
  lastName: string;
  email: string;
  workspaceName: string;
}): Promise<ActionResult> {
  await requireAdmin('owner');
  const parsed = AdminCoachRequest.safeParse({ action: 'create', ...input });
  if (!parsed.success || parsed.data.action !== 'create') {
    const field = parsed.success ? null : parsed.error.issues[0]?.path[0];
    if (field === 'email') return { ok: false, error: 'Enter a valid email.' };
    if (field === 'firstName') return { ok: false, error: 'Enter their first name.' };
    if (field === 'workspaceName') return { ok: false, error: 'Enter a workspace name (up to 80 characters).' };
    return { ok: false, error: 'Check the fields and try again.' };
  }
  const supabase = await createServerSupabase();
  const result = await invokeAdminCoach(supabase, parsed.data);
  revalidatePath('/coaches');
  if (!result.ok) return result;
  const name = `${parsed.data.firstName} ${parsed.data.lastName}`.trim();
  return { ok: true, message: `${name} added. They got an email to set a password.` };
}

/** What goes, why it can't be deleted yet, and the coach's rows of the billing list about a subscription. */
export async function loadDeletePreview(workspaceId: string): Promise<{ ok: true; preview: DeletePreview; billing: BillingListRow[] } | { ok: false; error: string }> {
  await requireAdmin('owner');
  if (!UUID.test(workspaceId)) return { ok: false, error: GENERIC_ERROR };
  const supabase = await createServerSupabase();
  const [{ data, error }, billing] = await Promise.all([
    supabase.rpc('admin_coach_delete_preview', { p_workspace_id: workspaceId }),
    supabase.rpc('admin_billing_list', { p_ws: workspaceId }),
  ]);
  if (error) return { ok: false, error: adminErrorMessage(error) };
  // Without the rows the window still says why it can't delete; the database refuses either way.
  if (billing.error) console.error('coaches: could not load the billing rows', billing.error.code ?? '');
  const rows = (billing.data ?? []) as unknown as BillingListRow[];
  return { ok: true, preview: data as unknown as DeletePreview, billing: rows.filter(isSubscriptionRow) };
}

/** Delete coach (decision A): the workspace and everything in it. Clients keep their accounts and get an email. */
export async function deleteCoach(workspaceId: string, confirmName: string, code?: string): Promise<ActionResult> {
  const admin = await requireAdmin('owner');
  if (typeof workspaceId !== 'string' || !UUID.test(workspaceId) || typeof confirmName !== 'string') return { ok: false, error: GENERIC_ERROR };
  const supabase = await createServerSupabase();
  // A code from the last 10 minutes (the Edge Function asks the database again).
  const fresh = await ensureFreshCode(supabase, admin.userId, code);
  if (!fresh.ok) return fresh;
  const result = await invokeAdminCoach(supabase, { action: 'delete', workspaceId, confirmName });
  revalidatePath('/coaches');
  if (!result.ok) return result;
  if (!('deleted' in result.data)) return { ok: false, error: GENERIC_ERROR };
  return { ok: true, message: deletedMessage(result.data) };
}

/**
 * Sova for one coach in one workspace. Turning it on needs a code from the last 10 minutes (`form`, once the dialog
 * asked for one); turning it off stays quick. The database checks all of it again.
 */
export async function setSova(workspaceId: string, coachId: string, on: boolean, coachName: string | null, form?: FormData): Promise<ActionResult> {
  const admin = await requireAdmin('owner');
  if (typeof workspaceId !== 'string' || !UUID.test(workspaceId) || typeof coachId !== 'string' || !UUID.test(coachId) || typeof on !== 'boolean') {
    return { ok: false, error: GENERIC_ERROR };
  }
  const supabase = await createServerSupabase();
  if (on) {
    const fresh = await ensureFreshCode(supabase, admin.userId, form instanceof FormData ? form.get('code') : undefined);
    if (!fresh.ok) return fresh;
  }
  const args = { p_workspace: workspaceId, p_coach: coachId };
  const { error } = await supabase.rpc(on ? 'admin_assistant_access_add' : 'admin_assistant_access_remove', args);
  revalidatePath('/coaches');
  if (error) return { ok: false, error: adminErrorMessage(error) };
  const words = sovaWords(typeof coachName === 'string' ? coachName : null);
  return { ok: true, message: on ? words.doneOn : words.doneOff };
}
