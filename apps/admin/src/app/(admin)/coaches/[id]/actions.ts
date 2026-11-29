'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/admin';
import { GENERIC_ERROR, UUID, type ActionResult } from '@/lib/actions-shared';
import { invokeAdminCoach } from '@/lib/admin-coach';
import { ensureFreshCode } from '@/lib/admin-security/verify';
import { createServerSupabase } from '@/lib/supabase/server';

/**
 * Reset two-step sign-in (SEC4): owners only, at aal2 (requireAdmin, then the admin-coach Edge Function checks again).
 * Removes the coach's passkeys, authenticator app (kept for an admin's admin site), recovery codes and trusted devices,
 * and ends their sessions; the password stays and they set two-step up again at their next sign-in. Audited.
 */
export async function resetTwoStep(userId: string, code?: string): Promise<ActionResult> {
  const admin = await requireAdmin('owner');
  if (typeof userId !== 'string' || !UUID.test(userId)) return { ok: false, error: GENERIC_ERROR };
  const supabase = await createServerSupabase();
  // A code from the last 10 minutes (the Edge Function asks the database again).
  const fresh = await ensureFreshCode(supabase, admin.userId, code);
  if (!fresh.ok) return fresh;
  const result = await invokeAdminCoach(supabase, { action: 'reset_two_step', userId });
  revalidatePath(`/coaches/${userId}`);
  if (!result.ok) return result;
  if (!('reset' in result.data)) return { ok: false, error: GENERIC_ERROR };
  const notes = [
    result.data.adminSiteAuthenticatorKept ? 'They are an admin, so their authenticator app was kept for the admin site.' : '',
    result.data.sessionsEnded ? '' : 'Their open sessions could not be ended here, but they are locked out of the coach site.',
  ].filter(Boolean);
  return { ok: true, message: ['Two-step sign-in reset. They set it up again at their next sign-in.', ...notes].join(' ') };
}
