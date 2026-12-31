import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createMailer, type Mailer } from '../send-invite/mailer.ts';
import { purgeStorage as defaultPurgeStorage, purgeUntilEmpty, type StorageObject } from '../_shared/purge-storage.ts';
import { renderClientDeletedEmail } from './email.ts';
import { createPosthogEraser, type PosthogEraser } from './posthog.ts';
import { withErrorReporting } from '../_shared/report-error.ts';
import { secretKey, publishableKey } from '../_shared/keys.ts';

// "Delete my account" from the phone (Apple requires it in the app; go-live plan Task 3).
// POST, no body, the signed-in client's JWT. Only that client can delete themselves: the user comes from the JWT.
//   200 { deleted: true }                        done (also when the account was already deleted: safe to retry)
//   401 { error: 'unauthorized' }                no or bad JWT
//   403 { error: 'reauth_required', message }    the sign-in behind this session is older than 10 minutes: the app
//                                                asks for the password (or code) again, then retries
//   409 { error: 'coach_account', message }      coaches close their account by email instead
//   500 { error: 'retry' }                       files or account not removed yet; nothing told to the coach
// Order: who is it → refuse coaches → capture name and coach email → remove files → delete the auth user (the
// database erases every row with it, migration 20261110000100) → then, best effort, a second file sweep, PostHog and
// the coach's email.

export const REAUTH_MESSAGE = 'For your security, sign in again to delete your account.';
/** How recent the sign-in behind the session must be (security review L4). */
export const RECENT_SIGN_IN_SECONDS = 10 * 60;

/**
 * When the user last proved who they are in this session, in epoch seconds: the newest `amr` timestamp (password,
 * one-time code, recovery, TOTP...). Unlike `iat`, a token refresh does not move it, so a phone left signed in for
 * days cannot delete the account with a freshly refreshed token. Null when the token carries no usable amr.
 * Only call this on a token the auth server has already accepted (getUser): it does not check the signature.
 */
export function lastSignInAt(jwt: string): number | null {
  try {
    const part = jwt.split('.')[1];
    if (!part) return null;
    const b64 = part.replaceAll('-', '+').replaceAll('_', '/');
    const payload: unknown = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
    const amr = (payload as { amr?: unknown }).amr;
    if (!Array.isArray(amr)) return null;
    const times = amr
      .map((a) => (a as { timestamp?: unknown })?.timestamp)
      .filter((t): t is number => typeof t === 'number' && Number.isFinite(t));
    return times.length ? Math.max(...times) : null;
  } catch {
    return null;
  }
}

export const COACH_ACCOUNT_MESSAGE =
  "Coach accounts are closed by email. Write to support@sovafit.app and we'll do it for you.";

export interface HandlerDeps {
  /** Service-role client. Lives only in this Edge Function, never in app code. */
  supabaseAdmin: SupabaseClient;
  supabaseUrl: string;
  anonKey: string;
  mailer: Mailer;
  /** Null when no PostHog server key is configured: that step is skipped. */
  posthog: PosthogEraser | null;
  /** Injectable for tests (e.g. a storage failure). */
  purgeStorage?: (admin: SupabaseClient, objects: StorageObject[]) => Promise<{ removed: number }>;
  /** Clock in ms, injectable for tests. */
  now?: () => number;
}

type DeletionInfo = {
  is_coach: boolean;
  client_name: string;
  coach_email: string | null;
  coach_first_name: string | null;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const done = () => json({ deleted: true });
const retry = () => json({ error: 'retry' }, 500);

/** Logs the step and message only: never tokens, emails or names. */
function logFailure(step: string, err: unknown) {
  console.error(`delete-account: ${step} failed`, err instanceof Error ? err.message : String(err));
}

export function createHandler(deps: HandlerDeps) {
  const { supabaseAdmin: admin } = deps;
  const purge = deps.purgeStorage ?? defaultPurgeStorage;
  const clock = deps.now ?? Date.now;

  /** The user's files still there (one page: at most the API's row limit). */
  async function userFiles(userId: string): Promise<StorageObject[]> {
    const { data, error } = await admin.rpc('storage_objects_for_user', { p_user: userId });
    if (error) throw error;
    return (data ?? []) as StorageObject[];
  }

  /** The files in one conversation's folder, {workspace}/{conversation}/ (one page). */
  async function conversationFiles(folder: string): Promise<StorageObject[]> {
    const { data, error } = await admin.storage.from('message-images').list(folder, { limit: 1000 });
    if (error) throw error;
    return (data ?? []).filter((f) => f.id).map((f) => ({ bucket_id: 'message-images', name: `${folder}/${f.name}` }));
  }

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401);
    const token = authHeader.slice('Bearer '.length);
    const caller = createClient(deps.supabaseUrl, deps.anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await caller.auth.getUser(token);
    if (userError?.code === 'user_not_found') return done(); // a valid JWT whose account is already gone
    if (userError || !userData.user) return json({ error: 'unauthorized' }, 401);
    const userId = userData.user.id;

    // Security review L4: deleting cannot be undone, so a stolen or borrowed session is not enough. The person must
    // have signed in within the last 10 minutes.
    const signedInAt = lastSignInAt(token);
    if (signedInAt === null || clock() / 1000 - signedInAt > RECENT_SIGN_IN_SECONDS) {
      return json({ error: 'reauth_required', message: REAUTH_MESSAGE }, 403);
    }

    const { data: infoRows, error: infoError } = await admin.rpc('account_deletion_info', { p_user: userId });
    if (infoError) {
      logFailure('read account', infoError);
      return retry();
    }
    const info = (Array.isArray(infoRows) ? infoRows[0] : infoRows) as DeletionInfo | undefined;
    if (info?.is_coach) return json({ error: 'coach_account', message: COACH_ACCOUNT_MESSAGE }, 409);

    // The conversations go with the account, so note their folders for the second sweep before any file goes.
    const { data: conversations, error: conversationsError } = await admin
      .from('conversations')
      .select('id, workspace_id')
      .eq('client_id', userId);
    if (conversationsError) {
      logFailure('read conversations', conversationsError);
      return retry();
    }

    // Files first: once the auth user is gone this JWT no longer works, so a retry could not find them.
    try {
      await purgeUntilEmpty(admin, () => userFiles(userId), purge);
    } catch (err) {
      logFailure('remove files', err);
      return retry();
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError && deleteError.code !== 'user_not_found') {
      logFailure('delete account', deleteError);
      return retry();
    }

    // The data is gone. From here nothing can fail the deletion.

    // Sweep once more: a coach upload into the client's folders can race in between the first sweep and the delete.
    const lateLists = [
      () => userFiles(userId),
      ...(conversations ?? []).map((c) => () => conversationFiles(`${c.workspace_id}/${c.id}`)),
    ];
    for (const list of lateLists) {
      try {
        await purgeUntilEmpty(admin, list, purge);
      } catch (err) {
        logFailure('second file sweep', err);
      }
    }

    if (deps.posthog) {
      try {
        const outcome = await deps.posthog.erase(userId);
        if (outcome === 'ambiguous') {
          console.error('delete-account: PostHog has more than one person for this user; deleted none (check by hand)');
        }
      } catch (err) {
        logFailure('PostHog person delete', err);
      }
    } else {
      console.log('delete-account: PostHog server key not configured; skipping PostHog person delete');
    }

    if (info?.coach_email) {
      try {
        await deps.mailer.send({
          to: info.coach_email,
          ...renderClientDeletedEmail({
            coachFirstName: info.coach_first_name ?? '',
            clientName: info.client_name,
          }),
        });
      } catch (err) {
        logFailure('coach email', err);
      }
    }

    return done();
  };
}

if (import.meta.main) {
  const env = Deno.env;
  Deno.serve(
    withErrorReporting(
      'fn:delete-account',
      createHandler({
        supabaseAdmin: createClient(env.get('SUPABASE_URL')!, secretKey(env), {
          auth: { persistSession: false, autoRefreshToken: false },
        }),
        supabaseUrl: env.get('SUPABASE_URL')!,
        anonKey: publishableKey(env),
        mailer: createMailer(env),
        posthog: createPosthogEraser(env),
      }),
      { anonymous: true },
    ),
  );
}
