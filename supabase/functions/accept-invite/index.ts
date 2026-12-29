import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AcceptInviteRequest, checkBirthDate, type AcceptInviteResponse } from '@caltracker/shared';
import { withErrorReporting } from '../_shared/report-error.ts';
import { secretKey } from '../_shared/keys.ts';
import { deleteNewAccount, undoNewAccount, type UndoResult } from '../_shared/undo-new-account.ts';

// Join from the invite link (docs/superpowers/specs/2026-11-05-invite-join-design.md).
// verify_jwt is off (supabase/config.toml): callers are signed out and, with a publishable key, send no JWT at all.
// The raw invite token is the proof: it was emailed to the invited address, so holding it proves the
// client owns that inbox, and the account can be created already confirmed (no second email).
// The app then signs in with the email and password itself; no session is minted here.

export interface HandlerDeps {
  /** Service-role client. Lives only in this Edge Function, never in app code. */
  supabaseAdmin: SupabaseClient;
}

type JoinRow = {
  invite_id: string | null;
  status: 'valid' | 'expired' | 'used' | 'not_found';
  email: string | null;
  workspace_id: string | null;
  user_id: string | null;
  user_confirmed: boolean;
  user_is_coach: boolean;
};

const json = (body: AcceptInviteResponse | { error: string }, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refuse = (reason: Extract<AcceptInviteResponse, { ok: false }>['reason'], status = 200) =>
  json({ ok: false, reason }, status);
const serverError = () => json({ error: 'Something went wrong. Please try again.' }, 500);

/** A database error is a plain object, not an Error: its code and message. `details` can hold the row, so never that. */
export function errorText(err: unknown): string {
  if (typeof err !== 'object' || err === null) return String(err);
  const { code, message } = err as { code?: unknown; message?: unknown };
  const codeText = typeof code === 'string' ? code : '';
  let text = typeof message === 'string' ? message : 'unknown error';
  // Class 22 (bad value) messages quote the value itself, which can be a date of birth.
  if (codeText.startsWith('22')) text = text.replace(/"[^"]*"/g, '"…"');
  return `${codeText} ${text}`.trim();
}

/** Never log the password, token or personal data: only the step, the error's code and its message. */
function logFailure(step: string, err: unknown) {
  console.error(`accept-invite: ${step} failed`, errorText(err));
}

/** Tomorrow's date in UTC (ISO): the latest "today" anywhere on Earth, give or take a few hours. */
function utcTomorrow(): string {
  return new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
}

export function createHandler({ supabaseAdmin: admin }: HandlerDeps) {
  async function accountNowExists(token: string): Promise<boolean> {
    const { data } = await admin.rpc('invite_for_join', { token });
    const row = (Array.isArray(data) ? data[0] : data) as JoinRow | undefined;
    return Boolean(row?.user_id);
  }

  /** The account stays without its date of birth: marked like an older app's join, so Today asks for the date. */
  async function askForBirthDateLater(userId: string) {
    const { error } = await admin.auth.admin.updateUserById(userId, { app_metadata: { dob_pending: true } });
    if (error) logFailure('mark date of birth pending', error);
  }

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return refuse('invalid_request', 400);
    }
    const parsed = AcceptInviteRequest.safeParse(raw);
    if (!parsed.success) return refuse('invalid_request', 400);
    const { token, password, firstName, lastName, dateOfBirth, agreement } = parsed.data;
    // Sovafit is for adults 18 and over (8 Dec 2026). Checked against tomorrow in UTC, so an 18th birthday that has
    // already begun in the client's time zone counts; the database trigger checks the same again.
    // No date of birth and no tick (the schema allows only both or neither): an app binary from before the age gate
    // running its built-in JS. Let the join through and mark the account dob_pending (app_metadata: only the server
    // can set it), so Today's "Add your date of birth" card can't be put away until a date is saved.
    // TODO: remove this fallback (and dob_pending) once the minimum supported binary has the date of birth form.
    const legacy = dateOfBirth === undefined;
    const birth = legacy ? null : checkBirthDate(dateOfBirth, utcTomorrow());
    if (birth && !birth.ok) return refuse(birth.reason === 'under_18' ? 'under_18' : 'invalid_request', birth.reason === 'under_18' ? 200 : 400);

    const metadata = { first_name: firstName, last_name: lastName };
    const appMetadata = legacy ? { dob_pending: true } : {};

    // Two passes at most: if someone else creates an account with this email between our lookup and our
    // createUser, look again and take the path that fits what now exists.
    for (let pass = 0; pass < 2; pass++) {
      const { data: rows, error: lookupError } = await admin.rpc('invite_for_join', { token });
      if (lookupError) {
        logFailure('invite lookup', lookupError);
        return serverError();
      }
      const row = (Array.isArray(rows) ? rows[0] : rows) as JoinRow | undefined;
      if (!row || row.status === 'not_found' || !row.invite_id || !row.email) return refuse('not_found');
      if (row.status !== 'valid') return refuse(row.status);
      if (row.user_is_coach) return refuse('coach_account');
      // Someone already uses this account: never change its password. Signing in links the coach.
      if (row.user_id && row.user_confirmed) return refuse('account_exists');

      // A text or version we don't know is refused before anything is created. No agreement (an app without the
      // question) joins as before; the app asks later.
      if (agreement) {
        const { data: known, error } = await admin.from('agreement_versions').select('kind, version');
        if (error) logFailure('agreement versions', error);
        const isKnown = ([kind, version]: [string, string]) => known?.some((k) => k.kind === kind && k.version === version);
        if (!error && !Object.entries(agreement).every(isKnown)) return refuse('invalid_request', 400);
      }

      let userId: string;
      let createdHere = false;
      if (row.user_id) {
        // Signed up once but never confirmed. Holding the token proves the inbox, so take the account over:
        // a new password locks out anyone who registered this email without owning it.
        const { error } = await admin.auth.admin.updateUserById(row.user_id, {
          password,
          email_confirm: true,
          user_metadata: metadata,
          app_metadata: appMetadata,
        });
        if (error) {
          if (error.code === 'weak_password') return refuse('weak_password');
          logFailure('confirm unconfirmed account', error);
          return serverError();
        }
        const { error: profileError } = await admin
          .from('profiles')
          .update({ first_name: firstName, last_name: lastName })
          .eq('id', row.user_id);
        if (profileError) logFailure('profile name update', profileError);
        userId = row.user_id;
      } else {
        const { data, error } = await admin.auth.admin.createUser({
          email: row.email,
          password,
          email_confirm: true,
          user_metadata: metadata,
          app_metadata: appMetadata,
        });
        if (error || !data.user) {
          if (error?.code === 'weak_password') return refuse('weak_password');
          // An account with this email appeared a moment ago (a second tap on Join, or a regular sign-up).
          // Auth reports that as email_exists or as a database error depending on timing: look again.
          if (error?.code === 'email_exists' || (await accountNowExists(token))) continue;
          logFailure('create account', error);
          return serverError();
        }
        userId = data.user.id;
        createdHere = true;
      }

      // The date of birth goes on the profile (never in user_metadata, which is copied into every session token).
      const { error: dobError } = birth
        ? await admin.from('profiles').update({ date_of_birth: birth.date }).eq('id', userId)
        : { error: null };
      if (dobError) {
        logFailure('date of birth', dobError);
        if (dobError.hint !== 'under_18') {
          const undo: UndoResult = createdHere ? await undoNewAccount(admin, userId, 'accept-invite') : { kind: 'kept' };
          if (undo.kind !== 'removed') await askForBirthDateLater(userId);
          if (undo.kind === 'linked' && undo.workspaceId === row.workspace_id) return json({ ok: true, email: row.email });
        } else if (createdHere) {
          await deleteNewAccount(admin, userId, 'accept-invite');
        }
        return dobError.hint === 'under_18' ? refuse('under_18') : serverError();
      }

      // Not saved: join anyway, like an app without the question, and the app asks later. Undoing the account as above
      // would lock the client out: deleting an account also deletes the open invites to its email
      // (20261110000100_deletion_ready.sql), so their link would stop working.
      if (agreement) {
        const { error } = await admin.rpc('record_agreements_for', {
          p_user_id: userId,
          p_agreements: agreement,
          p_source: 'join',
        });
        if (error) logFailure('agreement', error);
      }

      const { data: outcome, error: acceptError } = await admin.rpc('accept_invite_for', {
        p_invite_id: row.invite_id,
        p_user_id: userId,
      });
      if (!acceptError && outcome === 'ok') return json({ ok: true, email: row.email });

      if (acceptError) logFailure('accept', acceptError);
      if (createdHere) {
        // Don't leave behind an account nobody asked for.
        const undo = await undoNewAccount(admin, userId, 'accept-invite');
        // The accept did go through and only its reply was lost: this is a join.
        if (undo.kind === 'linked' && undo.workspaceId === row.workspace_id) return json({ ok: true, email: row.email });
      } else if (outcome === 'used' || outcome === 'expired' || outcome === 'not_found') {
        // The invite changed under us (another tap, a resend or a cancel), but the account is now confirmed with
        // the password just chosen. Signing in works, and links the coach if an open invite remains.
        return refuse('account_exists');
      }
      if (outcome === 'used' || outcome === 'expired' || outcome === 'not_found') return refuse(outcome);
      if (outcome === 'coach_account' || outcome === 'other_coach') return refuse(outcome);
      if (outcome) logFailure('accept', new Error(String(outcome)));
      return serverError();
    }
    return refuse('account_exists');
  };
}

if (import.meta.main) {
  const env = Deno.env;
  Deno.serve(
    withErrorReporting(
      'fn:accept-invite',
      createHandler({
        supabaseAdmin: createClient(env.get('SUPABASE_URL')!, secretKey(env), {
          auth: { persistSession: false, autoRefreshToken: false },
        }),
      }),
    ),
  );
}
