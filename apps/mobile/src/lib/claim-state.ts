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
 * The check failed. Only for now (no signal, an outage, a timeout; checkFailureKind): keep what is shown (the saved link
 * included), so connected clients are never moved out by a dropped connection or a server hiccup. A definitive refusal
 * of the read-only check (e.g. a removed or paused client the database now turns away): the saved link is forgotten and
 * the client is moved out to the "could not check" screen, so a cached link can't keep them in the app launch after
 * launch. A failed Join keeps the Join screen. `saved`: the coach link saved on the phone, used when nothing is shown yet
 * (an offline check can fail before the launch's own read of the saved link has finished).
 */
export function claimedAfterFailure(
  prev: Claimed | null,
  userId: string,
  mode: 'claim' | 'read',
  error: unknown,
  saved: ClaimedWorkspace | null = null,
): { claimed: Claimed; forgetSaved: boolean } {
  const forgetSaved = forgetsSavedClaim(mode, error);
  // Nothing shown yet (the check failed before the saved link was drawn): the saved link counts as what is shown.
  const kept = prev?.userId === userId ? prev : claimedFromSaved(null, userId, saved);
  return { claimed: kept && !forgetSaved ? kept : noCoach(userId), forgetSaved };
}

/** PostgREST's own "can't reach the database right now" codes, and Postgres's statement timeout. */
const TRANSIENT_CODES = /^(PGRST00[0-3]|57014)$/;

/**
 * Whether a failed coach-link check is only for now (no signal, an outage, a timeout: keep the client where they are)
 * or a definitive refusal (the database turned them away: 42501, an expired or invalid token PGRST301/302, HTTP 401/403,
 * or a raise of its own). Transient: a network failure (AbortError and TimeoutError included), HTTP status 500 or more,
 * PGRST000–003, 57014, or no error code at all (a 502 gateway page or an empty body PostgREST couldn't parse).
 * "No coach row" is not a failure: the check answers null and the saved link is forgotten there.
 */
export function checkFailureKind(error: unknown): 'transient' | 'definitive' {
  if (isOfflineError(error)) return 'transient';
  const e = typeof error === 'object' && error !== null ? (error as { code?: unknown; status?: unknown; name?: unknown }) : {};
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return 'transient';
  if (typeof e.status === 'number' && e.status >= 500) return 'transient';
  if (typeof e.code !== 'string' || e.code === '') return 'transient';
  if (TRANSIENT_CODES.test(e.code)) return 'transient';
  return 'definitive';
}

/** A failed read-only check that was a definitive refusal: the saved coach link must go. */
export function forgetsSavedClaim(mode: 'claim' | 'read', error: unknown): boolean {
  return mode === 'read' && checkFailureKind(error) === 'definitive';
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
