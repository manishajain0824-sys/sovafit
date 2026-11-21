'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/admin';
import { GENERIC_ERROR, UUID, type ActionResult } from '@/lib/actions-shared';
import { invokeAdminCoach } from '@/lib/admin-coach';
import { createServerSupabase } from '@/lib/supabase/server';

/**
 * Reset two-step sign-in (SEC4): owners only, at aal2 (requireAdmin, then the admin-coach Edge Function checks again).
 * Removes the coach's passkeys, authenticator app, recovery codes and trusted devices and ends their sessions; the
 * password stays and they set two-step up again at their next sign-in. Audited.
 */
export async function resetTwoStep(userId: string): Promise<ActionResult> {
  await requireAdmin('owner');
  if (!UUID.test(userId)) return { ok: false, error: GENERIC_ERROR };
  const supabase = await createServerSupabase();
  const result = await invokeAdminCoach(supabase, { action: 'reset_two_step', userId });
  revalidatePath(`/coaches/${userId}`);
  if (!result.ok) return result;
  if (!('reset' in result.data)) return { ok: false, error: GENERIC_ERROR };
  return { ok: true, message: 'Two-step sign-in reset. They set it up again at their next sign-in.' };
}
