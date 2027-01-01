import { assert, assertEquals } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Mailer } from '../send-invite/mailer.ts';
import type { StorageObject } from '../_shared/purge-storage.ts';
import { createHandler, MESSAGES, type HandlerDeps } from './index.ts';

// Mocked Supabase clients only: no local stack needed. The database half is proven by
// supabase/tests/admin_coach.test.sql.

const OWNER = '00000000-0000-4000-8000-000000000001';
const WS = '00000000-0000-4000-8000-0000000000aa';
const COACH = '00000000-0000-4000-8000-000000000002';
const STAFF = '00000000-0000-4000-8000-000000000003';
const NEW_USER = '00000000-0000-4000-8000-000000000009';

type Result = { data: unknown; error: { code?: string; message: string } | null };
type Call = { name: string; args?: unknown };
const ok = (data: unknown): Result => ({ data, error: null });
const fail = (code: string, message = 'boom'): Result => ({ data: null, error: { code, message } });

/**
 * The caller's client. Tokens: 'owner' (owner at aal2), 'owner-aal1' (owner, password only), 'support', 'bad'
 * (invalid JWT). The database's admin_require_owner raises 42501 for everyone but the aal2 owner.
 */
function fakeCaller(token: string, rpcs: Record<string, Result> = {}, calls: Call[] = []) {
  return {
    auth: {
      getUser: (_jwt: string) =>
        Promise.resolve(
          token === 'bad'
            ? { data: { user: null }, error: { message: 'invalid JWT' } }
            : { data: { user: { id: OWNER } }, error: null },
        ),
    },
    rpc: (name: string, args?: unknown) => {
      calls.push({ name, args });
      if (name === 'admin_require_owner') {
        return Promise.resolve(token === 'owner' || token === 'owner-stale' ? ok(true) : fail('42501', 'admin: not authorised'));
      }
      if (name === 'admin_require_owner_fresh') {
        if (token === 'owner-stale') return Promise.resolve(fail('42501', 'admin: fresh code needed'));
        return Promise.resolve(token === 'owner' ? ok(true) : fail('42501', 'admin: not authorised'));
      }
      return Promise.resolve(rpcs[name] ?? fail('XX000', `unexpected rpc ${name}`));
    },
  } as unknown as SupabaseClient;
}

/** The one audit query the function makes; records its filters. */
function auditQuery(details: unknown, calls: Call[]) {
  const filters: Record<string, unknown> = {};
  const q = {
    select: () => q,
    eq: (col: string, value: unknown) => {
      filters[col] = value;
      return q;
    },
    order: () => q,
    limit: () => q,
    maybeSingle: () => {
      calls.push({ name: 'admin_audit_log', args: filters });
      return Promise.resolve(ok(details ? { details } : null));
    },
  };
  return q;
}

function fakeAdmin(o: {
  rpcs?: Record<string, Result | Result[]>;
  invite?: { data: { user: { id: string } | null }; error: { code?: string; message: string } | null };
  deleteUserError?: Record<string, { code?: string; message: string }>;
  factors?: { id: string; factor_type: string; status: string }[];
  factorsError?: { status?: number; message: string };
  passkeys?: { id: string }[];
  passkeysError?: { status?: number; code?: string; message: string };
  deleteFactorError?: { status?: number; message: string };
  isAdmin?: boolean;
  /** The file store: admin_coach_delete_files lists what is left of it, at most 1,000 rows a call. */
  files?: StorageObject[];
  /** The recorded delete of a workspace that is gone. */
  recordedDelete?: unknown;
  /** Accounts that still exist (getUserById). */
  existingUsers?: string[];
} = {}) {
  const calls: Call[] = [];
  const removed: StorageObject[] = [];
  const invited: { email: string; options: unknown }[] = [];
  const deletedUsers: string[] = [];
  const deletedFactors: string[] = [];
  const deletedPasskeys: string[] = [];
  const queues = new Map(Object.entries(o.rpcs ?? {}).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]));
  const client = {
    from: (table: string) => (table === 'admin_audit_log' ? auditQuery(o.recordedDelete, calls) : {
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: o.isAdmin ? { user_id: COACH } : null, error: null }) }) }),
    }),
    rpc: (name: string, args?: unknown) => {
      calls.push({ name, args });
      if (name === 'admin_coach_delete_files' && o.files) {
        const left = () => o.files!.filter((f) => !removed.some((r) => r.bucket_id === f.bucket_id && r.name === f.name));
        return Object.assign(Promise.resolve(ok(left().slice(0, 1000))), {
          range: (from: number, to: number) => Promise.resolve(ok(left().slice(from, Math.min(to + 1, from + 1000)))),
        });
      }
      const q = queues.get(name);
      if (!q || q.length === 0) return Promise.resolve(fail('XX000', `unexpected rpc ${name}`));
      return Promise.resolve(q.length > 1 ? q.shift()! : q[0]!);
    },
    auth: {
      admin: {
        inviteUserByEmail: (email: string, options: unknown) => {
          invited.push({ email, options });
          return Promise.resolve(o.invite ?? { data: { user: { id: NEW_USER } }, error: null });
        },
        updateUserById: () => Promise.resolve({ data: {}, error: null }),
        getUserById: (id: string) =>
          Promise.resolve(
            o.existingUsers?.includes(id)
              ? { data: { user: { id } }, error: null }
              : { data: { user: null }, error: { code: 'user_not_found', message: 'User not found' } },
          ),
        deleteUser: (id: string) => {
          deletedUsers.push(id);
          return Promise.resolve({ data: {}, error: o.deleteUserError?.[id] ?? null });
        },
        mfa: {
          listFactors: () =>
            Promise.resolve(o.factorsError ? { data: null, error: o.factorsError } : { data: { factors: o.factors ?? [] }, error: null }),
          deleteFactor: ({ id }: { id: string }) => {
            deletedFactors.push(id);
            return Promise.resolve({ data: {}, error: o.deleteFactorError ?? null });
          },
        },
        passkey: {
          listPasskeys: () =>
            Promise.resolve(o.passkeysError ? { data: null, error: o.passkeysError } : { data: o.passkeys ?? [], error: null }),
          deletePasskey: ({ passkeyId }: { passkeyId: string }) => {
            deletedPasskeys.push(passkeyId);
            return Promise.resolve({ data: null, error: null });
          },
        },
      },
    },
    storage: {
      from: (bucket: string) => ({
        remove: (names: string[]) => {
          for (const name of names) removed.push({ bucket_id: bucket, name });
          return Promise.resolve({ data: [], error: null });
        },
      }),
    },
  } as unknown as SupabaseClient;
  return { client, calls, removed, invited, deletedUsers, deletedFactors, deletedPasskeys };
}

type Sent = Parameters<Mailer['send']>[0];
function fakeMailer(failFor: string[] = []) {
  const sent: Sent[] = [];
  const mailer: Mailer = {
    send(msg) {
      if (failFor.includes(msg.to)) return Promise.reject(new Error('Resend down'));
      sent.push(msg);
      return Promise.resolve();
    },
  };
  return { mailer, sent };
}

function setup(o: {
  token?: string;
  admin?: ReturnType<typeof fakeAdmin>;
  callerRpcs?: Record<string, Result>;
  mailer?: ReturnType<typeof fakeMailer>;
  deps?: Partial<HandlerDeps>;
  passkeys?: boolean;
} = {}) {
  const admin = o.admin ?? fakeAdmin();
  const mail = o.mailer ?? fakeMailer();
  const callerCalls: Call[] = [];
  const handler = createHandler({
    supabaseAdmin: admin.client,
    createCallerClient: () => fakeCaller(o.token ?? 'owner', o.callerRpcs, callerCalls),
    mailer: mail.mailer,
    publicSiteUrl: 'https://sovafit.app/',
    passkeysEnabled: () => Promise.resolve(o.passkeys ?? true),
    ...o.deps,
  });
  const call = (body: unknown, headers: Record<string, string> = { Authorization: `Bearer ${o.token ?? 'owner'}` }) =>
    handler(new Request('http://x/admin-coach', { method: 'POST', headers, body: JSON.stringify(body) }));
  return { handler, call, admin, mail, callerCalls };
}

const createBody = {
  action: 'create',
  email: ' Sam@SamFit.com ',
  firstName: 'Sam',
  lastName: 'Rivera',
  workspaceName: 'Sam Fit Coaching',
};
const deleteBody = { action: 'delete', workspaceId: WS, confirmName: 'Luca Banks Coaching' };
const preview = {
  workspace_name: 'Luca Banks Coaching',
  coach_name: 'Luca Banks',
  delete_account_ids: [COACH, STAFF],
  blocker: '',
};
const deleteResult = {
  workspace_name: 'Luca Banks Coaching',
  coach_name: 'Luca Banks',
  delete_account_ids: [COACH, STAFF],
  clients: [
    { user_id: 'k', email: 'kay@x.test', first_name: 'Kay' },
    { user_id: 'v', email: 'vic@x.test', first_name: 'Vic' },
  ],
};
const files = [
  { bucket_id: 'meal-photos', name: `${WS}/v/m.webp` },
  { bucket_id: 'avatars', name: `${COACH}/avatar.webp` },
];

// ---------- Auth ----------

Deno.test('401 without a bearer token, and for a bad JWT', async () => {
  const { call, admin } = setup({ token: 'bad' });
  assertEquals((await call(createBody, {})).status, 401);
  assertEquals((await call(createBody)).status, 401);
  assertEquals(admin.calls.length, 0);
});

Deno.test('403 for support and for an owner without two-step (aal1); no service-role call is made', async () => {
  for (const token of ['support', 'owner-aal1']) {
    const { call, admin } = setup({ token });
    const create = await call(createBody);
    assertEquals(create.status, 403, token);
    const del = await call(deleteBody);
    assertEquals(del.status, 403, token);
    assertEquals(admin.calls.length, 0, token);
    assertEquals(admin.invited.length, 0, token);
  }
});

Deno.test('405 for GET, 400 for a bad body', async () => {
  const { handler, call } = setup();
  assertEquals((await handler(new Request('http://x', { method: 'GET' }))).status, 405);
  assertEquals((await call({ action: 'create', email: 'nope' })).status, 400);
  assertEquals((await call({ action: 'delete', workspaceId: 'x', confirmName: 'y' })).status, 400);
});

// ---------- Create ----------

Deno.test('create: invites the coach, creates the workspace as the calling owner', async () => {
  const admin = fakeAdmin({ rpcs: { admin_coach_email_status: ok('new'), admin_create_coach: ok(WS) } });
  const { call } = setup({ admin });
  const res = await call(createBody);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { created: true, userId: NEW_USER, workspaceId: WS });
  assertEquals(admin.invited, [
    {
      email: 'sam@samfit.com',
      options: { data: { first_name: 'Sam', last_name: 'Rivera' }, redirectTo: 'https://sovafit.app/set-password' },
    },
  ]);
  // Nothing more: we never record an agreement for the coach. They agree themselves on /set-password.
  assertEquals(admin.calls, [
    { name: 'admin_coach_email_status', args: { p_admin_id: OWNER, p_email: 'sam@samfit.com' } },
    { name: 'admin_create_coach', args: { p_admin_id: OWNER, p_user_id: NEW_USER, p_workspace_name: 'Sam Fit Coaching' } },
  ]);
});

Deno.test('create: refuses a coach, an admin or an existing client account, with a clear message and no invite', async () => {
  for (const [status, error, message] of [
    ['coach', 'is_coach', MESSAGES.isCoach],
    ['admin', 'is_admin', MESSAGES.isAdmin],
    ['client', 'has_account', MESSAGES.hasAccount],
  ] as const) {
    const admin = fakeAdmin({ rpcs: { admin_coach_email_status: ok(status) } });
    const res = await setup({ admin }).call(createBody);
    assertEquals(res.status, 409, status);
    assertEquals(await res.json(), { error, message }, status);
    assertEquals(admin.invited.length, 0, status);
  }
});

Deno.test('create: an account created in the meantime is refused as an existing account', async () => {
  const admin = fakeAdmin({
    rpcs: { admin_coach_email_status: ok('new') },
    invite: { data: { user: null }, error: { code: 'email_exists', message: 'exists' } },
  });
  const res = await setup({ admin }).call(createBody);
  assertEquals(res.status, 409);
  assertEquals((await res.json()).error, 'has_account');
});

Deno.test('create: if the workspace step fails, the new account is removed again', async () => {
  const admin = fakeAdmin({ rpcs: { admin_coach_email_status: ok('new'), admin_create_coach: fail('XX000') } });
  const res = await setup({ admin }).call(createBody);
  assertEquals(res.status, 500);
  assertEquals(admin.deletedUsers, [NEW_USER]);
});

Deno.test('create: refuses to send an invite without a site URL', async () => {
  const admin = fakeAdmin({ rpcs: { admin_coach_email_status: ok('new') } });
  const res = await setup({ admin, deps: { publicSiteUrl: undefined } }).call(createBody);
  assertEquals(res.status, 500);
  assertEquals(admin.invited.length, 0);
});

// ---------- Delete ----------

function deleteAdmin(o: Parameters<typeof fakeAdmin>[0] = {}) {
  return fakeAdmin({ files, rpcs: { admin_delete_coach: ok(deleteResult) }, ...o });
}

Deno.test('delete: the workspace, then the coaches’ accounts, one email per client, then the files', async () => {
  const admin = deleteAdmin();
  const mail = fakeMailer();
  const { call, callerCalls } = setup({ admin, mailer: mail, callerRpcs: { admin_coach_delete_preview: ok(preview) } });
  const res = await call(deleteBody);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), {
    deleted: true,
    workspaceName: 'Luca Banks Coaching',
    clientsEmailed: 2,
    emailsFailed: 0,
    accountsNotDeleted: 0,
    filesLeft: false,
  });
  // The preview runs as the caller (owner + aal2 checked by the database again).
  assertEquals(callerCalls.map((c) => c.name), ['admin_require_owner', 'admin_require_owner_fresh', 'admin_coach_delete_preview']);
  assertEquals(admin.calls[0], {
    name: 'admin_delete_coach',
    args: { p_admin_id: OWNER, p_workspace_id: WS, p_confirm_name: 'Luca Banks Coaching' },
  });
  for (const c of admin.calls.slice(1)) {
    assertEquals(c, { name: 'admin_coach_delete_files', args: { p_workspace_id: WS, p_user_ids: [COACH, STAFF] } });
  }
  assertEquals(admin.removed, [
    { bucket_id: 'meal-photos', name: `${WS}/v/m.webp` },
    { bucket_id: 'avatars', name: `${COACH}/avatar.webp` },
  ]);
  assertEquals(admin.deletedUsers, [COACH, STAFF]);
  assertEquals(mail.sent.map((m) => m.to), ['kay@x.test', 'vic@x.test']);
  assertEquals(mail.sent[0]!.subject, 'Your coach has closed their Sovafit workspace');
  assert(mail.sent[0]!.text.includes('Hi Kay,'));
  assert(mail.sent[0]!.text.includes('Luca Banks has closed their coaching workspace'));
});

Deno.test('delete: a failed email does not fail the delete; it is counted and the others still go', async () => {
  const admin = deleteAdmin();
  const mail = fakeMailer(['kay@x.test']);
  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => errors.push(args);
  try {
    const res = await setup({ admin, mailer: mail, callerRpcs: { admin_coach_delete_preview: ok(preview) } }).call(deleteBody);
    assertEquals(res.status, 200);
    const body = await res.json();
    assertEquals(body.deleted, true);
    assertEquals(body.clientsEmailed, 1);
    assertEquals(body.emailsFailed, 1);
  } finally {
    console.error = original;
  }
  assertEquals(mail.sent.map((m) => m.to), ['vic@x.test']);
  assert(errors.some((e) => String(e).includes('client email failed')), 'the failure is logged');
  assert(!errors.some((e) => String(e).includes('kay@x.test')), 'the log has no email address');
});

Deno.test('delete: an account that can’t be deleted is counted, and the rest carries on', async () => {
  const admin = deleteAdmin({ deleteUserError: { [COACH]: { code: 'unexpected_failure', message: 'down' } } });
  const original = console.error;
  console.error = () => {};
  try {
    const res = await setup({ admin, callerRpcs: { admin_coach_delete_preview: ok(preview) } }).call(deleteBody);
    assertEquals(res.status, 200);
    assertEquals((await res.json()).accountsNotDeleted, 1);
  } finally {
    console.error = original;
  }
  assertEquals(admin.deletedUsers, [COACH, STAFF]);
});

Deno.test('delete: the typed name must match exactly; nothing is touched otherwise', async () => {
  const admin = deleteAdmin();
  const res = await setup({ admin, callerRpcs: { admin_coach_delete_preview: ok(preview) } }).call({
    ...deleteBody,
    confirmName: 'luca banks coaching',
  });
  assertEquals(res.status, 400);
  assertEquals(await res.json(), { error: 'confirm_mismatch', message: MESSAGES.confirmMismatch });
  assertEquals(admin.calls.length, 0);
});

Deno.test('delete: a blocker (caller is a member, or an admin coach) is shown and nothing is touched', async () => {
  const admin = deleteAdmin();
  const blocker = 'You can’t delete a workspace you belong to.';
  const res = await setup({ admin, callerRpcs: { admin_coach_delete_preview: ok({ ...preview, blocker }) } }).call(deleteBody);
  assertEquals(res.status, 409);
  assertEquals(await res.json(), { error: 'blocked', message: blocker });
  assertEquals(admin.calls.length, 0);
});

Deno.test('delete: an unknown workspace is 404', async () => {
  const res = await setup({ callerRpcs: { admin_coach_delete_preview: fail('P0002', 'admin: no such workspace') } }).call(
    deleteBody,
  );
  assertEquals(res.status, 404);
});

/** Runs `fn` with console.error silenced. */
async function quietly<T>(fn: () => Promise<T>): Promise<T> {
  const original = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = original;
  }
}

Deno.test('delete: when the database refuses or fails, no file and no account is touched', async () => {
  for (const [error, status, body] of [
    [
      fail('55000', 'admin: A coach in this workspace is a Sovafit admin. Remove them on the Admins page first.'),
      409,
      { error: 'blocked', message: 'A coach in this workspace is a Sovafit admin. Remove them on the Admins page first.' },
    ],
    [
      fail('22023', 'admin: type the workspace name exactly to confirm'),
      409,
      { error: 'blocked', message: 'Type the workspace name exactly to confirm.' },
    ],
    [fail('XX000'), 500, { error: 'retry', message: MESSAGES.deleteFailed }],
  ] as const) {
    const admin = deleteAdmin({ rpcs: { admin_delete_coach: error } });
    const res = await quietly(() => setup({ admin, callerRpcs: { admin_coach_delete_preview: ok(preview) } }).call(deleteBody));
    assertEquals(res.status, status);
    assertEquals(await res.json(), body);
    assertEquals(admin.removed, []);
    assertEquals(admin.deletedUsers, []);
  }
});

Deno.test('delete: every file goes when there are more than one list returns', async () => {
  const many = Array.from({ length: 2500 }, (_, i) => ({ bucket_id: 'meal-photos', name: `${WS}/v/${i}.webp` }));
  const admin = deleteAdmin({ files: many });
  const res = await setup({ admin, callerRpcs: { admin_coach_delete_preview: ok(preview) } }).call(deleteBody);
  assertEquals((await res.json()).filesLeft, false);
  assertEquals(new Set(admin.removed.map((f) => f.name)).size, 2500);
});

Deno.test('delete: only accounts the database confirmed count, not the ones from the earlier preview', async () => {
  const admin = deleteAdmin({ rpcs: { admin_delete_coach: ok({ ...deleteResult, delete_account_ids: [COACH] }) } });
  const res = await setup({ admin, callerRpcs: { admin_coach_delete_preview: ok(preview) } }).call(deleteBody);
  assertEquals(res.status, 200);
  await res.body?.cancel();
  assertEquals(admin.deletedUsers, [COACH]);
  for (const c of admin.calls.filter((c) => c.name === 'admin_coach_delete_files')) {
    assertEquals(c.args, { p_workspace_id: WS, p_user_ids: [COACH] });
  }
});

Deno.test('delete: files that can’t be removed are reported; the rest is done', async () => {
  const admin = deleteAdmin();
  const mail = fakeMailer();
  const res = await quietly(() =>
    setup({
      admin,
      mailer: mail,
      callerRpcs: { admin_coach_delete_preview: ok(preview) },
      deps: { purgeStorage: () => Promise.reject(new Error('storage down')) },
    }).call(deleteBody)
  );
  assertEquals(res.status, 200);
  assertEquals((await res.json()).filesLeft, true);
  assertEquals(admin.deletedUsers, [COACH, STAFF]);
  assertEquals(mail.sent.length, 2);
});

// The workspace is gone but files stayed: the same request again removes them.
const gone = { admin_coach_delete_preview: fail('P0002', 'admin: no such workspace') };
const recordedDelete = { workspace_id: WS, workspace_name: 'Luca Banks Coaching', deleted_account_ids: [COACH, STAFF] };

Deno.test('delete again: removes the files left by a recorded delete, without emails or account deletes', async () => {
  const admin = deleteAdmin({ recordedDelete });
  const mail = fakeMailer();
  const res = await setup({ admin, mailer: mail, callerRpcs: gone }).call(deleteBody);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), {
    deleted: true,
    workspaceName: 'Luca Banks Coaching',
    clientsEmailed: 0,
    emailsFailed: 0,
    accountsNotDeleted: 0,
    filesLeft: false,
  });
  assertEquals(admin.calls[0], { name: 'admin_audit_log', args: { action: 'delete_coach', 'details->>workspace_id': WS } });
  assertEquals(admin.removed, files);
  assertEquals(admin.deletedUsers, []);
  assertEquals(mail.sent, []);
});

Deno.test('delete again: an account that still exists keeps its files', async () => {
  const admin = deleteAdmin({ recordedDelete, existingUsers: [COACH] });
  const res = await setup({ admin, callerRpcs: gone }).call(deleteBody);
  assertEquals((await res.json()).accountsNotDeleted, 1);
  for (const c of admin.calls.filter((c) => c.name === 'admin_coach_delete_files')) {
    assertEquals(c.args, { p_workspace_id: WS, p_user_ids: [STAFF] });
  }
});

Deno.test('delete again: a wrong name, no recorded delete, or nothing left removes nothing', async () => {
  for (const [admin, body, status] of [
    [deleteAdmin({ recordedDelete }), { ...deleteBody, confirmName: 'Other' }, 400],
    [deleteAdmin(), deleteBody, 404],
    [deleteAdmin({ recordedDelete, files: [] }), deleteBody, 404],
  ] as const) {
    const res = await setup({ admin, callerRpcs: gone }).call(body);
    assertEquals(res.status, status);
    await res.body?.cancel();
    assertEquals(admin.removed, []);
    assertEquals(admin.deletedUsers, []);
  }
});

Deno.test('delete again: if the files still can’t be removed, it says so', async () => {
  const admin = deleteAdmin({ recordedDelete });
  const res = await quietly(() =>
    setup({ admin, callerRpcs: gone, deps: { purgeStorage: () => Promise.reject(new Error('storage down')) } }).call(deleteBody)
  );
  assertEquals(res.status, 500);
  assertEquals(await res.json(), { error: 'retry', message: MESSAGES.filesLeft });
});

// ---- Reset two-step sign-in (SEC4) ----

const RESET = { action: 'reset_two_step', userId: COACH };
const recorded = ok({ recovery_codes_left: 8, approved_passkeys: 2, trusted_devices: 3 });

Deno.test('reset: owner at aal2 records first, then removes the authenticator and every passkey', async () => {
  const admin = fakeAdmin({
    rpcs: { admin_reset_two_step: recorded },
    factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }, { id: 'f2', factor_type: 'totp', status: 'unverified' }],
    passkeys: [{ id: 'p1' }, { id: 'p2' }],
  });
  const { call } = setup({ admin });
  const res = await call(RESET);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { reset: true, passkeys: 2, authenticator: true, recoveryCodesLeft: 8, adminSiteAuthenticatorKept: false, sessionsEnded: true });
  assertEquals(admin.calls, [
    { name: 'admin_reset_two_step', args: { p_admin_id: OWNER, p_user_id: COACH, p_details: { passkeys: 2, authenticator: true, admin_site_authenticators_kept: 0 } } },
  ]);
  assertEquals(admin.deletedFactors, ['f1', 'f2']);
  assertEquals(admin.deletedPasskeys, ['p1', 'p2']);
});

Deno.test('reset: refused for support, an aal1 owner and a bad token, before any service-role call', async () => {
  for (const token of ['support', 'owner-aal1', 'bad']) {
    const admin = fakeAdmin({ rpcs: { admin_reset_two_step: recorded }, factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] });
    const res = await setup({ token, admin }).call(RESET);
    assert(res.status === 401 || res.status === 403, `${token}: ${res.status}`);
    await res.body?.cancel();
    assertEquals(admin.calls, []);
    assertEquals(admin.deletedFactors, []);
  }
});

Deno.test('reset: Supabase without passkey sign-in still resets the authenticator (and never asks for passkeys)', async () => {
  const admin = fakeAdmin({
    rpcs: { admin_reset_two_step: recorded },
    factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }],
    passkeysError: { status: 404, message: 'not found' },
  });
  const res = await setup({ admin, passkeys: false }).call(RESET);
  assertEquals(res.status, 200);
  assertEquals((await res.json()).passkeys, 0);
  assertEquals(admin.deletedFactors, ['f1']);
});

Deno.test('reset: a non-coach is a 404 and nothing in Supabase Auth is removed', async () => {
  const admin = fakeAdmin({
    rpcs: { admin_reset_two_step: fail('P0002', 'admin: not a coach') },
    factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }],
  });
  const res = await setup({ admin }).call(RESET);
  assertEquals(res.status, 404);
  assertEquals((await res.json()).message, MESSAGES.notCoach);
  assertEquals(admin.deletedFactors, []);
});

Deno.test('reset: your own account is refused with the database sentence', async () => {
  const admin = fakeAdmin({ rpcs: { admin_reset_two_step: fail('22023', "admin: you can't reset your own two-step sign-in here") } });
  const res = await setup({ admin }).call(RESET);
  assertEquals(res.status, 409);
  assertEquals((await res.json()).message, "You can't reset your own two-step sign-in here.");
});

Deno.test('reset: a failed removal after the database step asks to press Reset again', async () => {
  const admin = fakeAdmin({
    rpcs: { admin_reset_two_step: recorded },
    factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }],
    deleteFactorError: { status: 500, message: 'down' },
  });
  const res = await setup({ admin }).call(RESET);
  assertEquals(res.status, 500);
  assertEquals((await res.json()).message, MESSAGES.resetRetry);
});

Deno.test('reset: a bad user id is a 400', async () => {
  const res = await setup().call({ action: 'reset_two_step', userId: 'nope' });
  assertEquals(res.status, 400);
  await res.body?.cancel();
});

Deno.test('reset: with passkeys on, a failed passkey listing stops before anything changes', async () => {
  const admin = fakeAdmin({
    rpcs: { admin_reset_two_step: recorded },
    factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }],
    passkeysError: { status: 500, message: 'down' },
  });
  const res = await setup({ admin }).call(RESET);
  assertEquals(res.status, 500);
  await res.body?.cancel();
  assertEquals(admin.calls, []);
  assertEquals(admin.deletedFactors, []);
});

Deno.test('reset: a coach who is also an admin keeps their authenticator for the admin site', async () => {
  const admin = fakeAdmin({
    rpcs: { admin_reset_two_step: recorded },
    factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }],
    passkeys: [{ id: 'p1' }],
    isAdmin: true,
  });
  const res = await setup({ admin }).call(RESET);
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.adminSiteAuthenticatorKept, true);
  assertEquals(admin.deletedFactors, []);
  assertEquals(admin.deletedPasskeys, ['p1']);
});

Deno.test('reset: says so when the database could not end the sessions', async () => {
  const admin = fakeAdmin({ rpcs: { admin_reset_two_step: ok({ recovery_codes_left: 0, sessions_end_failed: true }) } });
  const res = await setup({ admin }).call(RESET);
  assertEquals((await res.json()).sessionsEnded, false);
});


// ---- A fresh code (last 10 minutes) for deletes and two-step resets ----

Deno.test('delete and reset: a stale code gets 428 fresh_code and nothing is touched', async () => {
  for (const body of [RESET, deleteBody]) {
    const admin = fakeAdmin({ rpcs: { admin_reset_two_step: recorded } });
    const { call } = setup({ admin, token: 'owner-stale' });
    const res = await call(body);
    assertEquals(res.status, 428);
    assertEquals(await res.json(), { error: 'fresh_code', message: 'Enter the 6-digit code from your authenticator app to confirm.' });
    assertEquals(admin.calls, []);
  }
});
