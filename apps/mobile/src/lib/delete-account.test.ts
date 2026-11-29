import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import {
  DELETE_LIST,
  DELETE_FAILED,
  canConfirmDelete,
  deleteMyAccount,
  deleteWithReauth,
  historyWarning,
  reauthenticate,
  type DeleteClient,
  type ReauthClient,
} from './delete-account';

const client = (result: { data?: unknown; error?: unknown } | Error): DeleteClient => ({
  functions: {
    invoke: () => (result instanceof Error ? Promise.reject(result) : Promise.resolve({ data: result.data ?? null, error: result.error ?? null })),
  },
});
const httpError = (status: number, body: unknown) =>
  new FunctionsHttpError(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

describe('Delete account: the confirmation', () => {
  it('turns the button on only for DELETE, ignoring spaces around it', () => {
    expect(canConfirmDelete('DELE')).toBe(false);
    expect(canConfirmDelete('delete')).toBe(true);
    expect(canConfirmDelete(' Delete ')).toBe(true);
    expect(canConfirmDelete('deleted')).toBe(false);
    expect(canConfirmDelete('')).toBe(false);
    expect(canConfirmDelete('DELETE')).toBe(true);
    expect(canConfirmDelete('  DELETE ')).toBe(true);
  });

  it('lists what is erased, as on the board', () => {
    expect(DELETE_LIST).toEqual([
      'Workouts, sets and personal bests',
      'Meals and food targets',
      'Body scans and goals',
      'Messages and photos you sent',
      'Community posts, comments and stickers',
    ]);
  });

  it('names the coach in the warning, or says "Your coach" when the name is unknown', () => {
    expect(historyWarning('Luca Banks')).toBe('Luca will no longer see your history. This can’t be undone.');
    expect(historyWarning(null)).toBe('Your coach will no longer see your history. This can’t be undone.');
  });
});

describe('deleteMyAccount', () => {
  it('is deleted on 200 { deleted: true }', async () => {
    await expect(deleteMyAccount(client({ data: { deleted: true } }))).resolves.toEqual({ status: 'deleted' });
  });

  it('passes on the coach message on 409', async () => {
    const message = "Coach accounts are closed by email. Write to support@sovafit.app and we'll do it for you.";
    await expect(deleteMyAccount(client({ error: httpError(409, { error: 'coach_account', message }) }))).resolves.toEqual({
      status: 'coach_account',
      message,
    });
  });

  it('asks to try again on a server error, no signal or anything unexpected', async () => {
    const retry = { status: 'retry', message: DELETE_FAILED };
    await expect(deleteMyAccount(client({ error: httpError(500, { error: 'retry' }) }))).resolves.toEqual(retry);
    await expect(deleteMyAccount(client({ error: new FunctionsFetchError('offline') }))).resolves.toEqual(retry);
    await expect(deleteMyAccount(client(new Error('boom')))).resolves.toEqual(retry);
    await expect(deleteMyAccount(client({ data: { something: 'else' } }))).resolves.toEqual(retry);
    expect(DELETE_FAILED).toBe('Something went wrong. Try again.');
  });
});

describe('reauth_required (a fresh sign-in before deleting)', () => {
  const message = 'For your security, sign in again to delete your account.';

  it('passes on the server message on 403 reauth_required', async () => {
    await expect(deleteMyAccount(client({ error: httpError(403, { error: 'reauth_required', message }) }))).resolves.toEqual({
      status: 'reauth_required',
      message,
    });
  });

  it('uses the standard wording when the 403 has no message, and treats other 403s as try again', async () => {
    await expect(deleteMyAccount(client({ error: httpError(403, { error: 'reauth_required' }) }))).resolves.toEqual({
      status: 'reauth_required',
      message: 'For your security, enter your password again to delete your account.',
    });
    await expect(deleteMyAccount(client({ error: httpError(403, { error: 'forbidden' }) }))).resolves.toEqual({ status: 'retry', message: DELETE_FAILED });
  });

  const auth = (error: unknown): ReauthClient & { calls: unknown[] } => {
    const calls: unknown[] = [];
    return {
      calls,
      auth: {
        signInWithPassword: (creds: { email: string; password: string }) => {
          calls.push(creds);
          return Promise.resolve({ error });
        },
      },
    };
  };

  it('reauthenticate signs in again with the account email and the typed password', async () => {
    const ok = auth(null);
    await expect(reauthenticate(ok, 'sam@x.com', 'pw')).resolves.toEqual({ ok: true });
    expect(ok.calls).toEqual([{ email: 'sam@x.com', password: 'pw' }]);
    await expect(reauthenticate(auth({ message: 'Invalid login credentials', status: 400 }), 'sam@x.com', 'bad')).resolves.toEqual({
      ok: false,
      message: 'That password didn’t work. Try again.',
    });
    await expect(reauthenticate(ok, null, 'pw')).resolves.toMatchObject({ ok: false });
    await expect(reauthenticate(ok, 'sam@x.com', '')).resolves.toMatchObject({ ok: false });
  });

  it('deleteWithReauth signs in, then retries the deletion', async () => {
    const order: string[] = [];
    const both: DeleteClient & ReauthClient = {
      auth: {
        signInWithPassword: () => {
          order.push('signIn');
          return Promise.resolve({ error: null });
        },
      },
      functions: {
        invoke: () => {
          order.push('delete');
          return Promise.resolve({ data: { deleted: true }, error: null });
        },
      },
    };
    await expect(deleteWithReauth(both, 'sam@x.com', 'pw')).resolves.toEqual({ status: 'deleted' });
    expect(order).toEqual(['signIn', 'delete']);
  });

  it('deleteWithReauth never calls delete when the password is wrong', async () => {
    let invoked = false;
    const both: DeleteClient & ReauthClient = {
      auth: { signInWithPassword: () => Promise.resolve({ error: { message: 'Invalid login credentials' } }) },
      functions: {
        invoke: () => {
          invoked = true;
          return Promise.resolve({ data: null, error: null });
        },
      },
    };
    await expect(deleteWithReauth(both, 'sam@x.com', 'bad')).resolves.toEqual({ status: 'reauth_failed', message: 'That password didn’t work. Try again.' });
    expect(invoked).toBe(false);
  });
});
