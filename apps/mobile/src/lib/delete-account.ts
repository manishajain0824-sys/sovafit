import { FunctionsHttpError } from '@supabase/supabase-js';
import { errorMessage } from '@caltracker/shared';
import { coachFirstName } from './coach-tab';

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
   * The server wants a fresh sign-in first (403 `reauth_required`): ask for the password, then deleteWithReauth().
   * Today's function never sends it, and a deletion that just works still comes back `deleted`.
   */
  | { status: 'reauth_required'; message: string }
  /** The password typed for that fresh sign-in didn't work: nothing was deleted. */
  | { status: 'reauth_failed'; message: string }
  | { status: 'retry'; message: string };

export type DeleteClient = {
  functions: { invoke: (name: string, options?: { method?: 'POST' }) => Promise<{ data: unknown; error: unknown }> };
};

async function bodyOf(error: FunctionsHttpError): Promise<unknown> {
  try {
    return await (error.context as Response).json();
  } catch {
    return null;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Deletes the signed-in client's account. Never throws: anything but a clear answer is "try again". */
export async function deleteMyAccount(client: DeleteClient): Promise<DeleteResult> {
  const retry: DeleteResult = { status: 'retry', message: DELETE_FAILED };
  try {
    const { data, error } = await client.functions.invoke('delete-account', { method: 'POST' });
    if (error instanceof FunctionsHttpError) {
      const body = await bodyOf(error);
      if (isRecord(body) && body.error === 'coach_account' && typeof body.message === 'string') {
        return { status: 'coach_account', message: body.message };
      }
      if (error.context instanceof Response && error.context.status === 403 && isRecord(body) && body.error === 'reauth_required') {
        const message = typeof body.message === 'string' && body.message.trim() ? body.message : errorMessage('delete_reauth_required');
        return { status: 'reauth_required', message };
      }
      return retry;
    }
    if (error) return retry;
    return isRecord(data) && data.deleted === true ? { status: 'deleted' } : retry;
  } catch {
    return retry;
  }
}

export type ReauthClient = {
  auth: { signInWithPassword: (credentials: { email: string; password: string }) => Promise<{ error: unknown }> };
};

/** Signs in again with the account's email and the typed password (a fresh session for delete-account). Never throws. */
export async function reauthenticate(
  client: ReauthClient,
  email: string | null | undefined,
  password: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const wrong = { ok: false as const, message: errorMessage('delete_reauth_failed') };
  if (!email || !password) return wrong;
  try {
    const { error } = await client.auth.signInWithPassword({ email, password });
    return error ? wrong : { ok: true };
  } catch {
    return { ok: false, message: DELETE_FAILED };
  }
}

/** After `reauth_required`: sign in again, then retry the deletion. Nothing is deleted when the password is wrong. */
export async function deleteWithReauth(client: DeleteClient & ReauthClient, email: string | null | undefined, password: string): Promise<DeleteResult> {
  const signedIn = await reauthenticate(client, email, password);
  if (!signedIn.ok) return { status: 'reauth_failed', message: signedIn.message };
  return deleteMyAccount(client);
}
