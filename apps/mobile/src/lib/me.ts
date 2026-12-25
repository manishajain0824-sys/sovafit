// Who is signed in, without re-reading the stored session for every request (build 18 launch speed).
// Every API module used to call supabase.auth.getSession() just to learn the user id, on top of the session read
// supabase-js already does for the request itself. The id is now taken from supabase-js's own auth events, which
// fire on the first session load, on sign-in, account switch, token refresh and sign-out (SIGNED_OUT: null at once).
// Until the first event arrives, it falls back to reading the stored session as before. Works offline: the stored
// session's user is known without any network call.
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

/** undefined: no auth event yet (ask supabase-js); null: signed out. */
let known: string | null | undefined;

/** Remembers the user of an auth event. Exported for the tests. */
export function noteSession(session: Session | null): void {
  known = session?.user.id ?? null;
}

supabase.auth.onAuthStateChange((_event, session) => noteSession(session));

/** The signed-in user's id, or null when signed out. No network call. */
export async function myUserId(): Promise<string | null> {
  if (known !== undefined) return known;
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/** The id already known from an auth event, without waiting (null when signed out or not known yet). */
export function myUserIdNow(): string | null {
  return known ?? null;
}

/** The signed-in user's id; throws `signedOut()` (default: "You are signed out. Sign in again.") when signed out. */
export async function requireMyId(signedOut: () => Error = () => new Error('You are signed out. Sign in again.')): Promise<string> {
  const id = await myUserId();
  if (!id) throw signedOut();
  return id;
}

/**
 * False once another account (or nobody) is signed in: a copy read for `userId` must then not be saved any more,
 * or it could outlive Sign out or land under the next account. True while no auth event has arrived yet (the very
 * first moments of a launch, before anyone could have switched).
 */
export function isSignedInAs(userId: string): boolean {
  return known === undefined || known === userId;
}

/** True when supabase-js still holds a sign-in (false after a failed refresh: requests then carry only the public key). */
export async function hasSession(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return data.session !== null;
}
