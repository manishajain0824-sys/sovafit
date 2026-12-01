import type { SupabaseClient } from '@supabase/supabase-js';
import { thumbPathOf, type BillingState, type Database, type TrialState } from '@caltracker/shared';
import { withVersion } from '@/lib/avatar-version';
import { loadBilling, loadWorkspaceBilling } from '@/lib/billing-read';
import { loadShareUsage } from '@/lib/privacy-prefs';
import type { GateCoach } from './gate';

// What the coach layout reads on the server (app/(coach)/layout.tsx), read in the browser for the shell pages, with the
// coach's own token (RLS). Each part fails soft, exactly as there: initials, no banner, no analytics.

export type ChromeData = {
  avatarUrl: string | null;
  trial: TrialState;
  limits: BillingState | null;
  shareUsage: boolean;
  /** Owner/test account (public.analytics_internal(): the caller's own email on the internal list). */
  internal: boolean;
};

export const NO_CHROME_DATA: ChromeData = { avatarUrl: null, trial: { kind: 'none' }, limits: null, shareUsage: false, internal: false };

export async function loadChromeData(supabase: SupabaseClient<Database>, coach: GateCoach): Promise<ChromeData> {
  const [avatarUrl, billing, limits, shareUsage, internal] = await Promise.all([
    coach.avatarPath
      ? supabase.storage
          .from('avatars')
          .createSignedUrl(thumbPathOf(coach.avatarPath), 60 * 60)
          .then(({ data, error }) => (error || !data ? null : withVersion(data.signedUrl, coach.profileUpdatedAt)))
          .catch(() => null)
      : Promise.resolve(null),
    loadWorkspaceBilling(supabase, coach.workspaceId),
    loadBilling(supabase, coach.workspaceId).catch(() => null),
    loadShareUsage(supabase, coach.userId).catch(() => false),
    Promise.resolve(supabase.rpc('analytics_internal')).then(({ data, error }) => !error && data === true).catch(() => false),
  ]);
  return { avatarUrl, trial: billing.state, limits, shareUsage, internal };
}
