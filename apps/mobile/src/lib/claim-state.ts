// What the coach-link check (session.tsx runCheck) does with its answer, and with the session supabase-js returns at
// launch. Pure, so the rules are unit tested (build 18 review: I1, M4).
import type { Session } from '@supabase/supabase-js';
import type { ClaimedWorkspace } from './claim';
import type { CoachAccount } from './coach-account';
import { isOfflineError } from './network-failure';

export type Claimed = {
  userId: string;
  workspace: ClaimedWorkspace | null;
  removedFrom: string | null;
  coachAccount: CoachAccount | null;
  pendingInvite: ClaimedWorkspace | null;
};

const noCoach = (userId: string): Claimed => ({ userId, workspace: null, removedFrom: null, coachAccount: null, pendingInvite: null });

/** The coach link saved on the phone, used until the check answers; never over an answer already in. */
export function claimedFromSaved(prev: Claimed | null, userId: string, saved: ClaimedWorkspace | null): Claimed | null {
  if (!saved || prev?.userId === userId) return prev;
  return { ...noCoach(userId), workspace: saved };
}

/**
 * The check failed. No signal: keep what is shown (the saved link included), so a connected client is never
 * disconnected by a dropped connection. Any other failure of the read-only check (a refusal, e.g. a removed or paused
 * client the database now turns away): the saved link is forgotten and the client is moved out to the "could not check"
 * screen, so a cached link can't keep them in the app launch after launch. A failed Join keeps the Join screen.
 */
export function claimedAfterFailure(
  prev: Claimed | null,
  userId: string,
  mode: 'claim' | 'read',
  error: unknown,
): { claimed: Claimed; forgetSaved: boolean } {
  const forgetSaved = forgetsSavedClaim(mode, error);
  const kept = prev?.userId === userId ? prev : null;
  return { claimed: kept && !forgetSaved ? kept : noCoach(userId), forgetSaved };
}

/** A failed read-only check that was not a dropped connection: the saved coach link must go. */
export function forgetsSavedClaim(mode: 'claim' | 'read', error: unknown): boolean {
  return mode === 'read' && !isOfflineError(error);
}

/**
 * The session to show once supabase-js has answered getSession(). Offline with an expired token, supabase-js answers
 * no session plus a network error (it keeps the stored session and retries later): keep the saved one on screen
 * rather than flashing the sign-in screen. Any other "no session" is signed out.
 */
export function sessionAfterLoad(answer: { session: Session | null; error: unknown }, stored: Session | null): Session | null {
  if (answer.session) return answer.session;
  if (stored && answer.error && isRetryableAuthError(answer.error)) return stored;
  return null;
}

function isRetryableAuthError(e: unknown): boolean {
  const name = typeof e === 'object' && e !== null ? (e as { name?: unknown }).name : undefined;
  return name === 'AuthRetryableFetchError' || isOfflineError(e);
}
