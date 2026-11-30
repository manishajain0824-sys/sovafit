import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { trialState, type BillingStatus, type Database, type TrialState } from '@caltracker/shared';

// The coach's trial, read as the signed-in coach: app_config is readable by everyone and workspace_billing by the
// workspace's coaches (RLS). Billing off, no row or an error: nothing to show (the coach site looks as it always has).

export type WorkspaceBilling = { state: TrialState; status: BillingStatus | null };

export async function loadWorkspaceBilling(supabase: SupabaseClient<Database>, workspaceId: string, now = new Date()): Promise<WorkspaceBilling> {
  try {
    const [config, billing] = await Promise.all([
      supabase.from('app_config').select('billing_enabled').limit(1).maybeSingle(),
      supabase.from('workspace_billing').select('status, trial_ends_at').eq('workspace_id', workspaceId).maybeSingle(),
    ]);
    const billingEnabled = config.data?.billing_enabled === true;
    const status = billing.data?.status ?? null;
    return {
      state: trialState({ billingEnabled, status, trialEndsAt: billing.data?.trial_ends_at ?? null }, now),
      status: billingEnabled ? status : null,
    };
  } catch {
    return { state: { kind: 'none' }, status: null };
  }
}
