import 'server-only';
import { cache } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServerSupabase } from '@/lib/supabase/server';
import type { BillingState, Database } from '@caltracker/shared';

// The trial and limit reads live in billing-read.ts (no `server-only`: the coach shell pages read them in the browser).
export { loadBilling, loadWorkspaceBilling, type WorkspaceBilling } from './billing-read';
import { loadBilling } from './billing-read';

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
