import type { SupabaseClient } from '@supabase/supabase-js';
import { authUnreachable, type Database, type DistanceUnit, type UnitPrefs, type Units } from '@caltracker/shared';
import { coachUnits } from '@/lib/coach-units';
import { vouchIsFresh } from '@/lib/coach-security/facts';
import { signInPath } from '@/lib/coach-security/next-path';

// The browser's coach gate for pages served as prebuilt shells (app/(coach-shell)): what requireCoach (lib/auth.ts) does
// on the server, split between the browser and the Worker's /api/vouch (src/worker/vouch.ts).
//
// The browser can't see the HttpOnly two-step cookies, so it never decides that a session is secure by itself. It reads
// what the coach's own token may read before two-step (their membership, profile and coach_secure_sessions row, plus
// the database's own coach_session_ok check), and when the database doesn't already accept the session it asks
// /api/vouch, which applies the full rule on the server side. The database stays the real guard: every data read on
// the page goes through RLS, which refuses a coach's token without a vouched session.
//
// Pure (no React, no window): the hook in use-coach.tsx feeds it the Supabase client and a fetch for /api/vouch.

export type GateCoach = {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  workspaceId: string;
  workspaceName: string;
  units: Units;
  /** The coach's own km/mi choice (profiles.distance_unit), or null when never chosen. */
  distanceUnit: DistanceUnit | null;
  /** Both display units: weight, and distance (the coach's km/mi choice, else derived from kg/lb). */
  unitPrefs: UnitPrefs;
  avatarPath: string | null;
  profileUpdatedAt: string | null;
  /** The session's id (JWT session_id), for the heartbeat. */
  sessionId: string;
};

export type GateResult =
  | { kind: 'ready'; coach: GateCoach; vouchedUntil: string }
  | { kind: 'redirect'; to: string }
  /** Couldn't check (network, Supabase or /api/vouch unavailable): the page offers to try again. */
  | { kind: 'error' };

export type VouchAnswer = { status: number; body: { ok?: boolean; error?: string; expiresAt?: string } | null };

/** Where a refused vouch sends the coach. `next`: the page they asked for (path and query). */
export function afterVouch(answer: VouchAnswer, next: string): GateResult | { kind: 'vouched'; expiresAt: string } {
  if (answer.status === 200 && answer.body?.ok && typeof answer.body.expiresAt === 'string') return { kind: 'vouched', expiresAt: answer.body.expiresAt };
  if (answer.status === 401) return { kind: 'redirect', to: signInPath(next) };
  if (answer.status === 403 && answer.body?.error === 'not_a_coach') return { kind: 'redirect', to: '/not-a-coach' };
  // Refused as cross-site: /security couldn't fix that (its rule would pass and send the coach straight back).
  if (answer.status === 403 && answer.body?.error === 'forbidden') return { kind: 'error' };
  // Not secure (or refused for any other reason): /security applies the rule on the server and picks the set-up, the
  // code step, the method check or the signed-out page, then comes back here.
  if (answer.status === 403) return { kind: 'redirect', to: securityPath(next) };
  return { kind: 'error' };
}

/** /security, coming back to `next` afterwards (lib/coach-security/next-path.ts checks it there). */
export function securityPath(next: string): string {
  return next && next !== '/home' ? `/security?next=${encodeURIComponent(next)}` : '/security';
}

type Claims = { sub?: unknown; session_id?: unknown; email?: unknown };

/** The database's view of this session: its own coach_secure_sessions row and coach_session_ok. */
export async function loadVouchState(supabase: SupabaseClient<Database>, sessionId: string): Promise<{ expires_at: string | null; ok: boolean }> {
  const [row, ok] = await Promise.all([
    supabase.from('coach_secure_sessions').select('expires_at').eq('session_id', sessionId).maybeSingle(),
    supabase.rpc('coach_session_ok'),
  ]);
  if (row.error) throw new Error(`Could not load the session's two-step state: ${row.error.message}`);
  if (ok.error) throw new Error(`Could not check the session's two-step state: ${ok.error.message}`);
  return { expires_at: row.data?.expires_at ?? null, ok: ok.data === true };
}

/**
 * Signed out: /sign-in, then back here. Supabase Auth out of reach: an error to retry (nobody knows yet whether the
 * visitor is signed in, so neither /sign-in nor the page). Not a coach: /not-a-coach. A session the database doesn't accept yet (or soon won't): ask
 * /api/vouch, then follow its answer (afterVouch). Otherwise the coach, ready for the page.
 */
export async function runGate(
  supabase: SupabaseClient<Database>,
  vouch: () => Promise<VouchAnswer>,
  next: string,
  nowMs = Date.now(),
): Promise<GateResult> {
  try {
    // getClaims refreshes an expired session and verifies the token (the project's signing key, or Supabase Auth).
    const { data, error } = await supabase.auth.getClaims();
    if (authUnreachable(error)) return { kind: 'error' };
    const claims = (data?.claims ?? null) as Claims | null;
    if (error || !claims || typeof claims.sub !== 'string' || !claims.sub) return { kind: 'redirect', to: signInPath(next) };
    const userId = claims.sub;
    const sessionId = typeof claims.session_id === 'string' ? claims.session_id : null;
    if (!sessionId) return { kind: 'redirect', to: signInPath(next) };

    const [membership, profile, state] = await Promise.all([
      supabase
        .from('workspace_members')
        .select('workspace_id, workspaces(name)')
        .eq('user_id', userId)
        .in('role', ['owner', 'staff'])
        .order('created_at', { ascending: true })
        .limit(1),
      supabase.from('profiles').select('first_name, last_name, units, distance_unit, avatar_path, updated_at').eq('id', userId).maybeSingle(),
      loadVouchState(supabase, sessionId),
    ]);
    if (membership.error || profile.error) return { kind: 'error' };
    const row = membership.data[0];
    if (!row) return { kind: 'redirect', to: '/not-a-coach' };

    let vouchedUntil = state.expires_at;
    if (!vouchIsFresh(state, nowMs) || !vouchedUntil) {
      const answer = afterVouch(await vouch(), next);
      if (answer.kind !== 'vouched') return answer;
      vouchedUntil = answer.expiresAt;
    }
    return {
      kind: 'ready',
      vouchedUntil,
      coach: {
        userId,
        email: typeof claims.email === 'string' ? claims.email : '',
        firstName: profile.data?.first_name ?? '',
        lastName: profile.data?.last_name ?? '',
        workspaceId: row.workspace_id,
        workspaceName: row.workspaces?.name ?? '',
        ...coachUnits(profile.data),
        avatarPath: profile.data?.avatar_path ?? null,
        profileUpdatedAt: profile.data?.updated_at ?? null,
        sessionId,
      },
    };
  } catch {
    return { kind: 'error' };
  }
}

/** Heartbeat: check this often, and vouch again when the row runs out within HEARTBEAT_AHEAD_MS. */
export const HEARTBEAT_MS = 5 * 60_000;
export const HEARTBEAT_AHEAD_MS = 15 * 60_000;

/**
 * One heartbeat: keeps the session's vouch from running out while the page stays open (the server pages vouch again on
 * every load; a shell page may sit open for hours). 'ok' (still good, or vouched again), a redirect (signed out,
 * epoch changed, cookie expired: the same answers as on load), or 'error' (try again next beat).
 */
export async function heartbeat(
  supabase: SupabaseClient<Database>,
  sessionId: string,
  vouch: () => Promise<VouchAnswer>,
  next: string,
  nowMs = Date.now(),
): Promise<{ kind: 'ok'; vouchedUntil: string } | { kind: 'redirect'; to: string } | { kind: 'error' }> {
  try {
    // A token that ran out while the tab sat idle is refreshed (and its cookie rewritten) before /api/vouch reads it.
    // Out of reach: not now. /api/vouch would find the old token run out and call the coach signed out.
    const { error } = await supabase.auth.getSession();
    if (authUnreachable(error)) return { kind: 'error' };
    const state = await loadVouchState(supabase, sessionId);
    if (state.ok && state.expires_at && Date.parse(state.expires_at) > nowMs + HEARTBEAT_AHEAD_MS) return { kind: 'ok', vouchedUntil: state.expires_at };
    const answer = afterVouch(await vouch(), next);
    if (answer.kind === 'vouched') return { kind: 'ok', vouchedUntil: answer.expiresAt };
    return answer.kind === 'redirect' ? answer : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}
