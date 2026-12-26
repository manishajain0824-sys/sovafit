import type { SupabaseClient } from '@supabase/supabase-js';
import { parseBillingState, trialState, type BillingState, type BillingStatus, type Database, type TrialState } from '@caltracker/shared';

// The coach's trial, read as the signed-in coach: app_config is readable by everyone and workspace_billing by the
// workspace's coaches (RLS). Billing off, no row or an error: nothing to show (the coach site looks as it always has).

export type WorkspaceBilling = { state: TrialState; status: BillingStatus | null; market: 'usd' | 'inr' };

export async function loadWorkspaceBilling(supabase: SupabaseClient<Database>, workspaceId: string, now = new Date()): Promise<WorkspaceBilling> {
  try {
    const [config, billing] = await Promise.all([
      supabase.from('app_config').select('billing_enabled').limit(1).maybeSingle(),
      supabase.from('workspace_billing').select('status, trial_ends_at, pending_tier_code, market').eq('workspace_id', workspaceId).maybeSingle(),
    ]);
    const billingEnabled = config.data?.billing_enabled === true;
    const status = billing.data?.status ?? null;
    return {
      state: trialState({ billingEnabled, status, trialEndsAt: billing.data?.trial_ends_at ?? null, planStarting: billing.data?.pending_tier_code != null }, now),
      status: billingEnabled ? status : null,
      market: billing.data?.market ?? 'usd',
    };
  } catch {
    return { state: { kind: 'none' }, status: null, market: 'usd' };
  }
}

// Coach billing step 4: what the coach website reads about the workspace's limits (public.my_billing,
// 20261130610000_billing_rebalance.sql). Everything here is a no-op while billing is not enforced: the banner, the
// seat line, the paused labels and the invite block all check `enforced` (billing/limits.ts).

/** The workspace's billing state, or null when it can't be read (the site then behaves as if billing were off). */
export async function loadBilling(supabase: SupabaseClient<Database>, workspaceId: string): Promise<BillingState | null> {
  const { data, error } = await supabase.rpc('my_billing', { p_ws: workspaceId });
  if (error) return null;
  return parseBillingState(data);
}

/**
 * When the owner last paid this price (public.my_billing_payments, owner only, newest first). Payments are not tied to a plan
 * there, so another amount or currency is another plan's. Null when there is none, it has no date or it can't be read.
 */
export async function loadPaidAt(supabase: SupabaseClient<Database>, workspaceId: string, price: { minor: number; currency: string }): Promise<string | null> {
  const { data, error } = await supabase.rpc('my_billing_payments', { p_ws: workspaceId });
  if (error) return null;
  // The generated type says every column is filled; paid_at can be null.
  return (data.find((p) => p.status === 'captured' && Number(p.amount_minor) === price.minor && p.currency.toUpperCase() === price.currency)?.paid_at as string | null | undefined) ?? null;
}

/** Whether one client is paused right now (billing enforced and a pause row). */
export async function isClientPaused(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  clientId: string,
  known?: BillingState | null,
): Promise<boolean> {
  const billing = known === undefined ? await loadBilling(supabase, workspaceId) : known;
  if (!billing?.enforced || billing.paused === 0) return false;
  const { data } = await supabase
    .from('paused_clients')
    .select('user_id')
    .eq('workspace_id', workspaceId)
    .eq('user_id', clientId)
    .maybeSingle();
  return data !== null;
}

/** "29 Dec 2026" for dates shown to the coach (trial end, next change of active clients). */
export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
