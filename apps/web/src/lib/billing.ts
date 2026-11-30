import 'server-only';
import { cache } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServerSupabase } from '@/lib/supabase/server';
import { parseBillingState, trialState, type BillingState, type BillingStatus, type Database, type TrialState } from '@caltracker/shared';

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
 * The signed-in coach's limits, read once per request (React's cache()): the coach layout and a client page's layout
 * both need them and render side by side, so they share one my_billing call. Null on any error, like loadBilling.
 */
export const getBilling = cache(async (workspaceId: string): Promise<BillingState | null> => {
  return loadBilling(await createServerSupabase(), workspaceId).catch(() => null);
});

/** Paused clients' ids, only while billing is enforced (a pause row means nothing otherwise). */
export async function loadPausedIds(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  billing: BillingState | null,
): Promise<string[]> {
  if (!billing?.enforced || billing.paused === 0) return [];
  const { data, error } = await supabase.from('paused_clients').select('user_id').eq('workspace_id', workspaceId);
  if (error) return [];
  return data.map((r) => r.user_id);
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

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Open (unexpired, unaccepted) invites: each holds a seat. Newest first. */
export async function loadOpenInvites(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
): Promise<{ id: string; email: string; sentOn: string }[]> {
  const { data, error } = await supabase
    .from('client_invites')
    .select('id, email, sent_at')
    .eq('workspace_id', workspaceId)
    .is('accepted_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('sent_at', { ascending: false });
  if (error) return [];
  return data.map((i) => ({ id: i.id, email: i.email, sentOn: shortDate(i.sent_at) }));
}

/** "29 Dec 2026" for dates shown to the coach (trial end, next change of active clients). */
export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Whether a coach can't message this client now: paused, and paused clients are locked out (billing step 4). */
export async function isClientLockedOut(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  clientId: string,
): Promise<boolean> {
  const billing = await loadBilling(supabase, workspaceId);
  if (!billing?.clientsLockedOut) return false;
  return isClientPaused(supabase, workspaceId, clientId, billing);
}

/** The time a server page renders at (pages compare dates against it; kept out of render for react-hooks/purity). */
export const renderedAt = (): number => Date.now();
