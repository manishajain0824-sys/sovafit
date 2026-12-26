'use server';

import { revalidatePath } from 'next/cache';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { requireAdmin } from '@/lib/admin';
import { adminErrorMessage, GENERIC_ERROR, UUID, type ActionResult } from '@/lib/actions-shared';
import { ensureFreshCode } from '@/lib/admin-security/verify';
import { MESSAGES } from '@/lib/admin-security/fresh';
import { ALREADY_HANDLED, NO_ANSWER, NOTE_MAX, noteProblem, type CheckAnswer } from '@/lib/billing-list';
import { createServerSupabase } from '@/lib/supabase/server';

// The two buttons of the "Needs attention" list. Owner admins only, with a 6-digit code from the last 10 minutes like the
// other owner changes; the database and billing-check ask for both again. Neither changes anything at Razorpay.

export type CheckResult = ({ ok: true } & CheckAnswer) | { ok: false; error: string; needsCode?: true; noAnswer?: true };

/** billing-check's answer, or null when it isn't one we know. */
function readAnswer(data: unknown): CheckAnswer | 'unreadable' | null {
  const { answer, status, saved } = (data ?? {}) as Record<string, unknown>;
  if (answer === 'unreadable') return answer;
  if (answer !== 'ended' && answer !== 'there' && answer !== 'not_found') return null;
  return { answer, status: typeof status === 'string' ? status : null, saved: saved === true };
}

/** Asks Razorpay about one subscription now and saves the answer (billing-check, which writes the audit row). */
export async function checkSubscription(subscriptionId: string, code?: string): Promise<CheckResult> {
  const admin = await requireAdmin('owner');
  if (typeof subscriptionId !== 'string' || !/^[A-Za-z0-9_]{1,40}$/.test(subscriptionId)) return { ok: false, error: GENERIC_ERROR };
  const supabase = await createServerSupabase();
  const fresh = await ensureFreshCode(supabase, admin.userId, code);
  if (!fresh.ok) return fresh;
  const reply = await supabase.functions.invoke<unknown>('billing-check', { body: { subscriptionId } });
  const error: unknown = reply.error;
  if (error) {
    const status = error instanceof FunctionsHttpError ? (error.context as Response).status : null;
    if (status === 428) return { ok: false, error: MESSAGES.freshNeeded, needsCode: true };
    if (status === 401 || status === 403) return { ok: false, error: "You don't have permission to do that." };
    return { ok: false, error: GENERIC_ERROR };
  }
  const answer = readAnswer(reply.data);
  if (!answer) return { ok: false, error: GENERIC_ERROR };
  if (answer === 'unreadable') return { ok: false, error: NO_ANSWER, noAnswer: true };
  revalidatePath('/billing');
  return { ok: true, ...answer };
}

/** Takes a held receipt or a flagged event off the list, with a note. Can't be undone. */
export async function markHandled(input: { kind: string; id: string; note: string; code?: string | undefined }): Promise<ActionResult | { ok: false; error: string; gone: true }> {
  const admin = await requireAdmin('owner');
  const { kind, id, note, code } = input;
  if ((kind !== 'event' && kind !== 'receipt') || typeof id !== 'string' || !UUID.test(id) || typeof note !== 'string' || note.trim().length > NOTE_MAX) {
    return { ok: false, error: GENERIC_ERROR };
  }
  const problem = noteProblem(note);
  if (problem) return { ok: false, error: problem };
  const supabase = await createServerSupabase();
  const fresh = await ensureFreshCode(supabase, admin.userId, code);
  if (!fresh.ok) return fresh;
  const { error } = await supabase.rpc('admin_billing_mark_handled', { p_kind: kind, p_id: id, p_note: note.trim() });
  if (error) {
    if (error.message === 'note_private') return { ok: false, error: 'No card or contact details.' };
    if (error.message === 'admin: fresh code needed') return { ok: false, error: MESSAGES.freshNeeded, needsCode: true };
    if (error.message === 'not_on_the_list') {
      revalidatePath('/billing');
      return { ok: false, error: ALREADY_HANDLED, gone: true };
    }
    return { ok: false, error: adminErrorMessage(error) };
  }
  revalidatePath('/billing');
  return { ok: true, message: 'marked as handled.' };
}
