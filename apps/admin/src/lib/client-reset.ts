import { clientResetRedirect } from '@caltracker/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Admin → client → Reset password. Sends the same email as the app's "Forgot password?" (apps/mobile/src/lib/
 * forgot-password.ts): its link is the app's universal link, which opens the app's own set-password screen. Without
 * redirectTo, recovery.html falls back to the coach site's /set-password. Coach resets are not sent from here.
 */
export function sendClientResetEmail(auth: Pick<SupabaseClient['auth'], 'resetPasswordForEmail'>, email: string) {
  return auth.resetPasswordForEmail(email, { redirectTo: clientResetRedirect() });
}
