import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AdminCoachRequest } from '@caltracker/shared';
import { createMailer, type Mailer } from '../send-invite/mailer.ts';
import {
  listAllObjects,
  purgeStorage as defaultPurgeStorage,
  purgeUntilEmpty,
  type StorageObject,
} from '../_shared/purge-storage.ts';
import { renderWorkspaceClosedEmail } from './email.ts';
import { withErrorReporting } from '../_shared/report-error.ts';
import { secretKey, publishableKey } from '../_shared/keys.ts';
import { undoNewAccount } from '../_shared/undo-new-account.ts';

// Admin site "Add coach" and "Delete coach" (owner admins only, two-step sign-in). The admin site only uses its
// secret key for two-step (apps/admin/src/lib/admin-security/store.ts): it calls this function with the admin's JWT, as
// it does send-invite. Migration 20261110004000_admin_coach.sql.
//
// POST { action: 'create', email, firstName, lastName, workspaceName }
//   200 { created: true, userId, workspaceId }
//   409 { error: 'is_coach' | 'is_admin' | 'has_account', message }   the email can't become a new coach
// POST { action: 'delete', workspaceId, confirmName }
//   200 { deleted: true, workspaceName, clientsEmailed, emailsFailed, accountsNotDeleted, filesLeft }
//   400 { error: 'confirm_mismatch', message }   404 { error: 'not_found', message }   409 { error: 'blocked', message }
// POST { action: 'reset_two_step', userId }   (mockup SEC4: a coach lost their phone and their recovery codes)
//   200 { reset: true, passkeys, authenticator, recoveryCodesLeft }
//   404 { error: 'not_found', message }   409 { error: 'blocked', message } (your own account)
// All: 401 no or bad JWT; 403 not an owner, or not signed in with two-step (aal1); 500 { error: 'retry', message }.
//
// Reset order: what Supabase Auth has (for the audit row) → the database (public.admin_reset_two_step: device epoch
// bumped so every session of the coach stops counting at once, recovery codes, approved passkeys and trusted devices
// cleared, every Supabase session of the coach deleted where the database allows it, audit row) → the authenticator
// factors and passkeys in Supabase Auth. A coach who is also an admin keeps their authenticator (the admin site needs
// it; the coach site no longer trusts it). Each step is safe to run again, so a failure after the database step asks
// the admin to retry. The password is not touched.
//
// Delete order: check (owner, preview, typed name, blockers) → delete the workspace in one transaction (it checks again;
// audit row, closed-workspace clients, every row) → delete the coaches' accounts → email the clients → remove the files
// (Storage API). Files last: a refused or failed delete leaves the workspace with all of them. From the workspace delete
// on, nothing fails the request: problems are logged and counted. Files that stayed (filesLeft): send the same request
// again. The workspace is gone, so it goes by the delete_coach audit row and only removes files.

export interface HandlerDeps {
  /** Service-role client. Lives only in this Edge Function, never in the admin site. */
  supabaseAdmin: SupabaseClient;
  /** A client that runs as the caller (their JWT), for the owner check and the preview. */
  createCallerClient: (authHeader: string) => SupabaseClient;
  mailer: Mailer;
  /** Where the set-password link in the coach's invite email points. Undefined means not configured. */
  publicSiteUrl: string | undefined;
  /** Minimum gap between client emails, in ms (Resend allows 2 requests/second). 0 disables pacing. */
  sendIntervalMs?: number;
  /** Is passkey sign-in on in Supabase Auth (GET /auth/v1/settings)? */
  passkeysEnabled: () => Promise<boolean>;
  /** Injectable for tests (e.g. a storage failure). */
  purgeStorage?: (admin: SupabaseClient, objects: StorageObject[]) => Promise<{ removed: number }>;
}

type DbError = { code?: string; message?: string } | null;

type Preview = {
  workspace_name: string;
  coach_name: string;
  delete_account_ids: string[];
  blocker: string;
};

type DeleteResult = {
  workspace_name: string;
  coach_name: string;
  delete_account_ids: string[];
  clients: { user_id: string; email: string; first_name: string }[];
};

export const MESSAGES = {
  freshCode: 'Enter the 6-digit code from your authenticator app to confirm.',
  isCoach: 'That email already belongs to a coach or staff member.',
  isAdmin: 'That email belongs to a Sovafit admin.',
  hasAccount:
    'That email already has a Sovafit account (a client). Adding an existing client as a coach isn’t supported yet.',
  confirmMismatch: 'Type the workspace name exactly to confirm.',
  notFound: 'That workspace no longer exists.',
  retry: 'Something went wrong and nothing was deleted. Please try again.',
  deleteFailed: 'Couldn’t delete the workspace. Please try again.',
  filesLeft: 'The workspace is deleted, but some of its files are still there. Please try again.',
  notCoach: 'That person is not a coach.',
  resetRetry: 'Two-step sign-in was only partly reset. Please press Reset again.',
  createFailed: 'Couldn’t add the coach. Please try again.',
  notUndone:
    'The coach’s account may have been made without a workspace, and it couldn’t be removed. It has to be checked by hand before you can add them again.',
} as const;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Logs the step and message only: never tokens, emails or names. */
function logFailure(step: string, err: unknown) {
  const message = err && typeof err === 'object' && 'message' in err ? String(err.message) : String(err);
  console.error(`admin-coach: ${step} failed`, message);
}

/** The database's "admin: …" message as a sentence, or null. */
function adminMessage(error: DbError): string | null {
  const m = /^admin: (.+)$/.exec(error?.message ?? '');
  if (!m) return null;
  const text = m[1]!;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}`;
}

export function createHandler(deps: HandlerDeps) {
  const { supabaseAdmin: admin, mailer } = deps;
  const purge = deps.purgeStorage ?? defaultPurgeStorage;
  const siteUrl = deps.publicSiteUrl?.replace(/\/+$/, '');
  const sendIntervalMs = deps.sendIntervalMs ?? 0;

  /**
   * Passkeys on the account. Without passkey sign-in switched on (Auth settings), nobody can have used one, and older
   * Auth (the local CI stack) has no passkey endpoints to ask. Null = couldn't tell.
   */
  async function listPasskeys(userId: string): Promise<{ id: string }[] | null> {
    try {
      if (!(await deps.passkeysEnabled())) return [];
    } catch (err) {
      logFailure('auth settings', err);
      return null;
    }
    const listed = await admin.auth.admin.passkey.listPasskeys({ userId });
    if (listed.error) {
      logFailure('list passkeys', listed.error);
      return null;
    }
    return listed.data ?? [];
  }

  const workspaceFiles = (workspaceId: string, userIds: string[]) =>
    admin.rpc('admin_coach_delete_files', { p_workspace_id: workspaceId, p_user_ids: userIds });

  /** Removes the files of a deleted workspace and its deleted accounts, until none are left. Throws if some stay. */
  function removeFiles(workspaceId: string, userIds: string[]) {
    return purgeUntilEmpty(
      admin,
      async () => {
        const { data, error } = await workspaceFiles(workspaceId, userIds);
        if (error) throw error;
        return (data ?? []) as StorageObject[];
      },
      purge,
    );
  }

  /**
   * A delete sent again for a workspace that is gone: removes files the first one left. Only for a recorded delete with
   * the same name, and never the files of an account that still exists. Nothing recorded or nothing left: 404.
   */
  async function finishDelete(workspaceId: string, confirmName: string): Promise<Response> {
    const { data: row, error } = await admin
      .from('admin_audit_log')
      .select('details')
      .eq('action', 'delete_coach')
      .eq('details->>workspace_id', workspaceId)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      logFailure('read recorded delete', error);
      return json({ error: 'retry', message: MESSAGES.filesLeft }, 500);
    }
    if (!row) return json({ error: 'not_found', message: MESSAGES.notFound }, 404);
    const recorded = row.details as { workspace_name: string; deleted_account_ids?: string[] };
    if (confirmName !== recorded.workspace_name) {
      return json({ error: 'confirm_mismatch', message: MESSAGES.confirmMismatch }, 400);
    }
    try {
      const gone: string[] = [];
      let accountsNotDeleted = 0;
      for (const id of recorded.deleted_account_ids ?? []) {
        const { error: userError } = await admin.auth.admin.getUserById(id);
        if (!userError) accountsNotDeleted++;
        else if (userError.code === 'user_not_found') gone.push(id);
        else throw userError;
      }
      const { removed } = await removeFiles(workspaceId, gone);
      if (removed === 0) return json({ error: 'not_found', message: MESSAGES.notFound }, 404);
      return json({
        deleted: true,
        workspaceName: recorded.workspace_name,
        clientsEmailed: 0,
        emailsFailed: 0,
        accountsNotDeleted,
        filesLeft: false,
      });
    } catch (err) {
      logFailure('remove files left', err);
      return json({ error: 'retry', message: MESSAGES.filesLeft }, 500);
    }
  }

  async function resetTwoStep(adminId: string, userId: string): Promise<Response> {
    const [factors, isAdmin] = await Promise.all([
      admin.auth.admin.mfa.listFactors({ userId }),
      admin.from('admin_users').select('user_id').eq('user_id', userId).maybeSingle(),
    ]);
    if (factors.error) {
      if ((factors.error as { status?: number }).status === 404) return json({ error: 'not_found', message: MESSAGES.notCoach }, 404);
      logFailure('list factors', factors.error);
      return json({ error: 'retry', message: MESSAGES.retry }, 500);
    }
    if (isAdmin.error) {
      logFailure('admin check', isAdmin.error);
      return json({ error: 'retry', message: MESSAGES.retry }, 500);
    }
    const passkeys = await listPasskeys(userId);
    if (!passkeys) return json({ error: 'retry', message: MESSAGES.retry }, 500);
    const totp = (factors.data?.factors ?? []).filter((f) => f.factor_type === 'totp');
    const authenticator = totp.some((f) => f.status === 'verified');
    // A coach who is also a CalTracker admin signs in to the admin site with their authenticator: it stays. The coach
    // site stops trusting it anyway (the database step clears the approved authenticator).
    const keptForAdminSite = isAdmin.data ? totp.length : 0;
    const removeTotp = isAdmin.data ? [] : totp;

    const { data: recorded, error: recordError } = await admin.rpc('admin_reset_two_step', {
      p_admin_id: adminId,
      p_user_id: userId,
      p_details: { passkeys: passkeys.length, authenticator, admin_site_authenticators_kept: keptForAdminSite },
    });
    if (recordError) {
      if (recordError.code === 'P0002') return json({ error: 'not_found', message: MESSAGES.notCoach }, 404);
      if (recordError.code === '42501') return json({ error: 'forbidden' }, 403);
      if (recordError.code === '22023') return json({ error: 'blocked', message: adminMessage(recordError) ?? MESSAGES.retry }, 409);
      logFailure('reset record', recordError);
      return json({ error: 'retry', message: MESSAGES.retry }, 500);
    }

    let failed = false;
    for (const f of removeTotp) {
      const { error } = await admin.auth.admin.mfa.deleteFactor({ userId, id: f.id });
      if (error && (error as { status?: number }).status !== 404) {
        failed = true;
        logFailure('remove authenticator', error);
      }
    }
    for (const p of passkeys) {
      const { error } = await admin.auth.admin.passkey.deletePasskey({ userId, passkeyId: p.id });
      if (error && (error as { status?: number }).status !== 404) {
        failed = true;
        logFailure('remove passkey', error);
      }
    }
    if (failed) return json({ error: 'retry', message: MESSAGES.resetRetry }, 500);
    const rec = (recorded ?? {}) as { recovery_codes_left?: number; sessions_end_failed?: boolean };
    const left = rec.recovery_codes_left ?? 0;
    return json({
      reset: true,
      passkeys: passkeys.length,
      authenticator,
      recoveryCodesLeft: left,
      adminSiteAuthenticatorKept: keptForAdminSite > 0,
      sessionsEnded: rec.sessions_end_failed !== true,
    });
  }

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401);
    const caller = deps.createCallerClient(authHeader);
    const { data: userData, error: userError } = await caller.auth.getUser(authHeader.slice('Bearer '.length));
    if (userError || !userData.user) return json({ error: 'unauthorized' }, 401);
    const adminId = userData.user.id;

    // Owner and two-step (aal2), checked by the database from the caller's JWT, before any service-role access.
    const { data: isOwner, error: ownerError } = await caller.rpc('admin_require_owner');
    if (ownerError && ownerError.code !== '42501') logFailure('owner check', ownerError);
    if (ownerError || isOwner !== true) return json({ error: 'forbidden' }, 403);

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return json({ error: 'invalid_request' }, 400);
    }
    const parsed = AdminCoachRequest.safeParse(raw);
    if (!parsed.success) return json({ error: 'invalid_request', issues: parsed.error.issues }, 400);
    const body = parsed.data;

    // Deleting a workspace and resetting a coach's two-step need a code from the last 10 minutes (and the admin site's
    // checked session), checked by the database from the caller's JWT.
    if (body.action === 'delete' || body.action === 'reset_two_step') {
      const { data: fresh, error: freshError } = await caller.rpc('admin_require_owner_fresh');
      if (freshError?.message === 'admin: fresh code needed') return json({ error: 'fresh_code', message: MESSAGES.freshCode }, 428);
      if (freshError && freshError.code !== '42501') logFailure('fresh code check', freshError);
      if (freshError || fresh !== true) return json({ error: 'forbidden' }, 403);
    }

    if (body.action === 'create') {
      if (!siteUrl) {
        console.error('admin-coach: PUBLIC_SITE_URL is not set; refusing to send a coach invite');
        return json({ error: 'misconfigured' }, 500);
      }
      const { data: status, error: statusError } = await admin.rpc('admin_coach_email_status', {
        p_admin_id: adminId,
        p_email: body.email,
      });
      if (statusError) {
        logFailure('email check', statusError);
        return statusError.code === '42501' ? json({ error: 'forbidden' }, 403) : json({ error: 'retry', message: MESSAGES.createFailed }, 500);
      }
      if (status === 'coach') return json({ error: 'is_coach', message: MESSAGES.isCoach }, 409);
      if (status === 'admin') return json({ error: 'is_admin', message: MESSAGES.isAdmin }, 409);
      if (status !== 'new') return json({ error: 'has_account', message: MESSAGES.hasAccount }, 409);

      // Creates the account and sends Supabase Auth's invite ("set your password") email.
      const invite = await admin.auth.admin.inviteUserByEmail(body.email, {
        data: { first_name: body.firstName, last_name: body.lastName },
        redirectTo: `${siteUrl}/set-password`,
      });
      if (invite.error || !invite.data.user) {
        if (invite.error?.code === 'email_exists') return json({ error: 'has_account', message: MESSAGES.hasAccount }, 409);
        logFailure('invite', invite.error);
        return json({ error: 'retry', message: MESSAGES.createFailed }, 500);
      }
      const userId = invite.data.user.id;

      const { data: workspaceId, error: createError } = await admin.rpc('admin_create_coach', {
        p_admin_id: adminId,
        p_user_id: userId,
        p_workspace_name: body.workspaceName,
      });
      if (createError || typeof workspaceId !== 'string') {
        logFailure('create workspace', createError);
        // Undo the account, so the same email can be tried again, unless the workspace was made and only the reply lost.
        const undo = await undoNewAccount(admin, userId, 'admin-coach');
        if (undo.kind === 'linked' && undo.role === 'owner') return json({ created: true, userId, workspaceId: undo.workspaceId });
        if (undo.kind !== 'removed') return json({ error: 'retry', message: MESSAGES.notUndone }, 500);
        return json({ error: 'retry', message: adminMessage(createError) ?? MESSAGES.createFailed }, 500);
      }
      return json({ created: true, userId, workspaceId });
    }

    if (body.action === 'reset_two_step') return resetTwoStep(adminId, body.userId);

    // ---- delete ----
    const { data: previewData, error: previewError } = await caller.rpc('admin_coach_delete_preview', {
      p_workspace_id: body.workspaceId,
    });
    if (previewError) {
      if (previewError.code === 'P0002') return finishDelete(body.workspaceId, body.confirmName);
      if (previewError.code === '42501') return json({ error: 'forbidden' }, 403);
      logFailure('preview', previewError);
      return json({ error: 'retry', message: MESSAGES.retry }, 500);
    }
    const preview = previewData as Preview;
    if (body.confirmName !== preview.workspace_name) {
      return json({ error: 'confirm_mismatch', message: MESSAGES.confirmMismatch }, 400);
    }
    if (preview.blocker) return json({ error: 'blocked', message: preview.blocker }, 409);

    const { data: deletedData, error: deleteError } = await admin.rpc('admin_delete_coach', {
      p_admin_id: adminId,
      p_workspace_id: body.workspaceId,
      p_confirm_name: body.confirmName,
    });
    if (deleteError) {
      if (deleteError.code === 'P0002') return json({ error: 'not_found', message: MESSAGES.notFound }, 404);
      if (deleteError.code === '42501') return json({ error: 'forbidden' }, 403);
      const message = adminMessage(deleteError);
      if (message && (deleteError.code === '55000' || deleteError.code === '22023')) {
        return json({ error: 'blocked', message }, 409);
      }
      logFailure('delete workspace', deleteError);
      return json({ error: 'retry', message: MESSAGES.deleteFailed }, 500);
    }
    const deleted = deletedData as DeleteResult;

    // The workspace is gone. From here nothing fails the request.
    const accountIds = deleted.delete_account_ids ?? [];
    let filesLeft = false;

    // Listed before the accounts go: some of their files are found through rows that go with the account.
    let known: StorageObject[] = [];
    try {
      known = await listAllObjects((from, to) => workspaceFiles(body.workspaceId, accountIds).range(from, to));
    } catch (err) {
      filesLeft = true;
      logFailure('list files', err);
    }

    let accountsNotDeleted = 0;
    for (const id of accountIds) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error && error.code !== 'user_not_found') {
        accountsNotDeleted++;
        logFailure('delete coach account', error);
      }
    }

    let clientsEmailed = 0;
    let emailsFailed = 0;
    let lastSendAt = 0;
    for (const client of deleted.clients ?? []) {
      try {
        const wait = lastSendAt + sendIntervalMs - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        lastSendAt = Date.now();
        await mailer.send({
          to: client.email,
          ...renderWorkspaceClosedEmail({ clientFirstName: client.first_name, coachName: deleted.coach_name }),
        });
        clientsEmailed++;
      } catch (err) {
        emailsFailed++;
        logFailure('client email', err);
      }
    }

    try {
      await purge(admin, known);
      await removeFiles(body.workspaceId, accountIds); // and anything uploaded since the list
    } catch (err) {
      filesLeft = true;
      logFailure('remove files', err);
    }

    return json({
      deleted: true,
      workspaceName: deleted.workspace_name,
      clientsEmailed,
      emailsFailed,
      accountsNotDeleted,
      filesLeft,
    });
  };
}

if (import.meta.main) {
  const env = Deno.env;
  const usesResend = Boolean(env.get('RESEND_API_KEY'));
  const supabaseUrl = env.get('SUPABASE_URL')!;
  const publicKey = publishableKey(env);
  // Client emails come from hello@ (mockup); invites keep invites@. The domain is verified once in Resend.
  const mailerEnv = {
    get: (key: string) =>
      key === 'INVITE_FROM_EMAIL' ? (env.get('NOTICE_FROM_EMAIL') ?? 'Sovafit <hello@sovafit.app>') : env.get(key),
  };
  Deno.serve(
    withErrorReporting(
      'fn:admin-coach',
      createHandler({
        supabaseAdmin: createClient(supabaseUrl, secretKey(env), {
          auth: { persistSession: false, autoRefreshToken: false },
        }),
        createCallerClient: (authHeader) =>
          createClient(supabaseUrl, publicKey, {
            global: { headers: { Authorization: authHeader } },
            auth: { persistSession: false, autoRefreshToken: false },
          }),
        mailer: createMailer(mailerEnv),
        publicSiteUrl: env.get('PUBLIC_SITE_URL') ?? (usesResend ? undefined : 'http://localhost:3000'),
        passkeysEnabled: async () => {
          const res = await fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: publicKey } });
          if (!res.ok) throw new Error(`auth settings ${res.status}`);
          return ((await res.json()) as { passkeys_enabled?: unknown }).passkeys_enabled === true;
        },
        sendIntervalMs: usesResend ? 550 : 0,
      }),
    ),
  );
}
