import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import type { CreditRow, ReferralRow } from './view';

export type ReferralData = { code: string; referrals: ReferralRow[]; credits: CreditRow[] };

/** The RPCs refuse with these while referrals are off (55000) or for staff, test and comped workspaces (42501). */
const HIDDEN = new Set(['55000', '42501']);

/**
 * The "Invite a coach" card's data, or null when the card must not show. The database decides who sees it (owner of
 * a real, paying-plan workspace, referrals_enabled on), so staff never get a code. The code is made on first ask.
 * Any other error also hides the card (logged), so Subscription itself still loads.
 */
export async function loadReferrals(supabase: SupabaseClient<Database>, workspaceId: string): Promise<ReferralData | null> {
  const code = await supabase.rpc('my_referral_code', { p_ws: workspaceId });
  if (code.error) {
    if (!HIDDEN.has(code.error.code ?? '')) console.error('my_referral_code failed', code.error.message);
    return null;
  }
  if (!code.data) return null;
  const [referrals, credits] = await Promise.all([
    supabase.rpc('my_referrals', { p_ws: workspaceId }),
    supabase.rpc('my_referral_credits', { p_ws: workspaceId }),
  ]);
  const failed = referrals.error ?? credits.error;
  if (failed || !referrals.data || !credits.data) {
    if (failed && !HIDDEN.has(failed.code ?? '')) console.error('referral list failed', failed.message);
    return null;
  }
  return { code: code.data, referrals: referrals.data, credits: credits.data };
}
