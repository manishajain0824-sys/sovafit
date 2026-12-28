import { errorMessage } from '@caltracker/shared';
import { coachFirstName } from './coach-tab';
import { functionAnswer } from './function-answer';
import { isNetworkFailure, isNoSignal } from './network-failure';

// Settings -> Delete account (the approved account-canvas Delete and Deleted boards). Pure copy and the call to the
// delete-account Edge Function, unit tested; the screens are delete-account.tsx and account-deleted.tsx.

export const DELETE_WORD = 'DELETE';

/** The button turns on once the client types DELETE, in any letter case (spaces around it are ignored). */
export const canConfirmDelete = (typed: string) => typed.trim().toUpperCase() === DELETE_WORD;

export const DELETE_LIST = [
  'Workouts, sets and personal bests',
  'Meals and food targets',
  'Body scans and goals',
  'Messages and photos you sent',
  'Community posts, comments and stickers',
] as const;

/** "Luca will no longer see your history. This can’t be undone." */
export function historyWarning(coachName: string | null | undefined): string {
  return `${coachFirstName(coachName) ?? 'Your coach'} will no longer see your history. This can’t be undone.`;
}

export const DELETE_FAILED = 'Something went wrong. Try again.';

export type DeleteResult =
  | { status: 'deleted' }
  /** A coach signed in on the phone: their account is closed by email (the server's message says how). */
  | { status: 'coach_account'; message: string }
  /**
   * The server wants a fresh sign-in first (403 `reauth_required`, when the last one is over 10 minutes old): ask for
   * the password, then deleteWithReauth().
   */
  | { status: 'reauth_required'; message: string }
  /** The password typed for that fresh sign-in didn't work: nothing was deleted. */
  | { status: 'reauth_failed'; message: string }
  /** `signedIn`: the password had worked, so the deletion may have too, with its answer lost. */
  | { status: 'retry'; message: string; signedIn?: true };

export type DeleteClient = {
  functions: { invoke: (name: string, options?: { method?: 'POST' }) => Promise<{ data: unknown; error: unknown }> };
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Deletes the signed-in client's account. Never throws: anything but a clear answer is "try again". */
export async function deleteMyAccount(client: DeleteClient): Promise<DeleteResult> {
  const retry: DeleteResult = { status: 'retry', message: DELETE_FAILED };
  try {
    const { data, error } = await client.functions.invoke('delete-account', { method: 'POST' });
    if (error) {
      const answer = await functionAnswer(error);
      const body = answer?.body;
      if (isRecord(body) && body.error === 'coach_account' && typeof body.message === 'string') {
        return { status: 'coach_account', message: body.message };
      }
      if (answer?.status === 403 && isRecord(body) && body.error === 'reauth_required') {
        const message = typeof body.message === 'string' && body.message.trim() ? body.message : errorMessage('delete_reauth_required');
        return { status: 'reauth_required', message };
      }
      return retry;
    }
    return isRecord(data) && data.deleted === true ? { status: 'deleted' } : retry;
  } catch {
    return retry;
  }
}

async function deleteSignedIn(client: DeleteClient): Promise<DeleteResult> {
  const result = await deleteMyAccount(client);
  return result.status === 'retry' ? { ...result, signedIn: true } : result;
}

export type ReauthClient = {
  auth: { signInWithPassword: (credentials: { email: string; password: string }) => Promise<{ error: unknown }> };
};

/** `other`: the sign-in failed for a reason that says nothing about the password. */
type SignInFailure = { ok: false; message: string; other?: true };

const WRONG_PASSWORD: SignInFailure = { ok: false, message: errorMessage('delete_reauth_failed') };

/** Too many tries, no signal and a server fault are never called a wrong password. */
function signInFailure(error: unknown): SignInFailure {
  const status = (error as { status?: unknown }).status;
  if (status === 429) return { ok: false, message: errorMessage('reset_rate_limited'), other: true };
  if (isNoSignal(error)) return { ok: false, message: errorMessage('network_offline'), other: true };
  if (isNetworkFailure(error) || (typeof status === 'number' && status >= 500)) return { ok: false, message: DELETE_FAILED, other: true };
  return WRONG_PASSWORD;
}

/** Signs in again with the account's email and the typed password (a fresh session for delete-account). Never throws. */
export async function reauthenticate(
  client: ReauthClient,
  email: string | null | undefined,
  password: string,
): Promise<{ ok: true } | SignInFailure> {
  if (!email || !password) return WRONG_PASSWORD;
  try {
    const { error } = await client.auth.signInWithPassword({ email, password });
    return error ? signInFailure(error) : { ok: true };
  } catch {
    return { ok: false, message: DELETE_FAILED, other: true };
  }
}

/**
 * After `reauth_required`: sign in again, then retry the deletion. Nothing is deleted when the sign-in fails.
 * `alreadySignedIn` (the last try was a `retry` with `signedIn`): the deletion goes first. If that try did delete the
 * account, its password works nowhere any more, while the server still answers `deleted`.
 */
export async function deleteWithReauth(
  client: DeleteClient & ReauthClient,
  email: string | null | undefined,
  password: string,
  alreadySignedIn = false,
): Promise<DeleteResult> {
  if (alreadySignedIn) {
    const again = await deleteSignedIn(client);
    if (again.status !== 'reauth_required') return again;
  }
  const signedIn = await reauthenticate(client, email, password);
  if (!signedIn.ok) return { status: signedIn.other ? 'retry' : 'reauth_failed', message: signedIn.message };
  return deleteSignedIn(client);
}
