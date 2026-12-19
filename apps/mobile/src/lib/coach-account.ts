import { noCoachScreen } from './coach-account-logic';
import { supabase } from './supabase';

export type CoachAccount = { name: string | null };

/**
 * When the signed-in user is a coach (owner or staff, no client role): their profile name. Null for everyone else, and
 * when it can't be checked (the "Ask your coach" screen is the safe fallback). Reads only the caller's own membership
 * rows, which RLS always allows (workspace_members_select, and coach_two_step keeps the caller's own row open).
 */
export async function coachAccountOf(userId: string): Promise<CoachAccount | null> {
  const { data, error } = await supabase.from('workspace_members').select('role').eq('user_id', userId);
  if (error || noCoachScreen(data.map((r) => r.role)) !== 'coach-account') return null;
  const profile = await supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle();
  return { name: profile.data?.full_name ?? null };
}

/** True for a coach (owner or staff), false for a client, null when it can't be checked (callers then refuse). */
export async function isCoachUser(userId: string): Promise<boolean | null> {
  const { data, error } = await supabase.from('workspace_members').select('role').eq('user_id', userId);
  if (error || !data) return null;
  return noCoachScreen(data.map((r) => r.role)) === 'coach-account';
}
