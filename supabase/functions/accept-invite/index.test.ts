import { assert, assertEquals } from '@std/assert';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { CURRENT_AGREEMENT_VERSIONS } from '@caltracker/shared';
import { createHandler, errorText } from './index.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const PASSWORD = 'new-password-123';
const DAY = 24 * 60 * 60 * 1000;
const DOB = '1990-03-07';
/** An ISO date `years` years before today (UTC). */
const yearsAgo = (years: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
};

const admin: SupabaseClient = createClient(URL_, SERVICE, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const handler = createHandler({ supabaseAdmin: admin });

const uid = () => crypto.randomUUID().slice(0, 8);
const workspaceIds: string[] = [];
const emails: string[] = [];

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
const email = (label: string) => {
  const e = `${label}-${uid()}@test.local`;
  emails.push(e);
  return e;
};

async function makeUser(address: string, opts: { confirmed?: boolean; password?: string } = {}) {
  const { data, error } = await admin.auth.admin.createUser({
    email: address,
    password: opts.password ?? 'old-password-123',
    email_confirm: opts.confirmed ?? true,
    user_metadata: { first_name: 'Old', last_name: 'Name' },
  });
  if (error) throw error;
  return data.user.id;
}
async function makeWorkspace(name: string) {
  const ownerId = await makeUser(email('coach'));
  const { data, error } = await admin.from('workspaces').insert({ name }).select('id').single();
  if (error) throw error;
  workspaceIds.push(data.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: data.id, user_id: ownerId, role: 'owner' });
  if (m.error) throw m.error;
  return { ws: data.id as string, ownerId };
}
async function makeInvite(
  ws: string,
  createdBy: string,
  to: string,
  opts: { expiredDaysAgo?: number; acceptedBy?: string } = {},
) {
  const token = newToken();
  const now = Date.now();
  const sentAt = opts.expiredDaysAgo ? new Date(now - (14 + opts.expiredDaysAgo) * DAY) : new Date(now);
  const { data, error } = await admin
    .from('client_invites')
    .insert({
      workspace_id: ws,
      email: to,
      first_name: 'Coach',
      last_name: 'Typed',
      token_hash: await sha256Hex(token),
      sent_at: sentAt.toISOString(),
      expires_at: new Date(sentAt.getTime() + 14 * DAY).toISOString(),
      created_by: createdBy,
      ...(opts.acceptedBy ? { accepted_at: new Date().toISOString(), accepted_by: opts.acceptedBy } : {}),
    })
    .select('id')
    .single();
  if (error) throw error;
  return { token, inviteId: data.id as string };
}

function call(body: unknown, method = 'POST') {
  return handler(
    new Request('http://localhost/accept-invite', {
      method,
      headers: { 'content-type': 'application/json' },
      body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    }),
  );
}
const join = (token: string, extra: Record<string, unknown> = {}) =>
  call({ token, password: PASSWORD, firstName: 'Sam', lastName: 'Lee', dateOfBirth: DOB, adult: true, ...extra });

async function findUser(address: string) {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.find((u) => u.email === address);
}
async function canSignIn(address: string, password: string) {
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: address, password });
  return !error;
}
async function membership(userId: string) {
  const { data, error } = await admin.from('workspace_members').select('workspace_id, role').eq('user_id', userId);
  if (error) throw error;
  return data;
}

async function cleanup() {
  // Workspaces first: their invites reference users (accepted_by) without cascade.
  for (const ws of workspaceIds.splice(0)) await admin.from('workspaces').delete().eq('id', ws);
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const doomed = new Set(emails.splice(0));
  for (const u of data?.users ?? []) if (u.email && doomed.has(u.email)) await admin.auth.admin.deleteUser(u.id);
}

function t(name: string, fn: () => Promise<void>) {
  Deno.test({
    name,
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
      try {
        await fn();
      } finally {
        await cleanup();
      }
    },
  });
}

t('a new email: creates a confirmed account with the edited names, links the coach, marks the invite used', async () => {
  const { ws, ownerId } = await makeWorkspace('Join A');
  const to = email('new');
  const { token, inviteId } = await makeInvite(ws, ownerId, to);

  const res = await join(token, { firstName: ' Samantha ', lastName: ' Lee-Smith ' });
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, email: to });

  const user = await findUser(to);
  assert(user?.email_confirmed_at, 'the account is already confirmed: no confirmation email');
  assert(await canSignIn(to, PASSWORD), 'the chosen password signs in');
  const { data: profile } = await admin.from('profiles').select('first_name, last_name, date_of_birth').eq('id', user.id).single();
  assertEquals(profile, { first_name: 'Samantha', last_name: 'Lee-Smith', date_of_birth: DOB });
  assertEquals(await membership(user.id), [{ workspace_id: ws, role: 'client' }]);
  const { data: invite } = await admin.from('client_invites').select('accepted_by, first_name').eq('id', inviteId).single();
  assertEquals(invite, { accepted_by: user.id, first_name: 'Coach' }, "the invite keeps the coach's original name");
});

t('the same link a second time reports used', async () => {
  const { ws, ownerId } = await makeWorkspace('Join B');
  const { token } = await makeInvite(ws, ownerId, email('twice'));
  assertEquals((await (await join(token)).json()).ok, true);
  assertEquals(await (await join(token)).json(), { ok: false, reason: 'used' });
});

t('an email with a confirmed account: account_exists, and its password is not touched', async () => {
  const { ws, ownerId } = await makeWorkspace('Join C');
  const to = email('existing');
  const userId = await makeUser(to, { password: 'kept-password-1' });
  const { token, inviteId } = await makeInvite(ws, ownerId, to);

  assertEquals(await (await join(token)).json(), { ok: false, reason: 'account_exists' });
  assert(await canSignIn(to, 'kept-password-1'));
  assertEquals(await membership(userId), []);
  const { data } = await admin.from('client_invites').select('accepted_at').eq('id', inviteId).single();
  assertEquals(data?.accepted_at, null, 'the invite stays open, so signing in still links the coach');
});

t('an unconfirmed account with that email: password replaced, confirmed and linked', async () => {
  const { ws, ownerId } = await makeWorkspace('Join D');
  const to = email('unconfirmed');
  const userId = await makeUser(to, { confirmed: false, password: 'squatter-pass-1' });
  const { token } = await makeInvite(ws, ownerId, to);

  assertEquals(await (await join(token)).json(), { ok: true, email: to });
  assert(await canSignIn(to, PASSWORD), 'the new password works');
  assert(!(await canSignIn(to, 'squatter-pass-1')), 'the old password no longer works');
  assert((await findUser(to))?.email_confirmed_at);
  const { data: profile } = await admin.from('profiles').select('first_name, last_name').eq('id', userId).single();
  assertEquals(profile, { first_name: 'Sam', last_name: 'Lee' });
  assertEquals(await membership(userId), [{ workspace_id: ws, role: 'client' }]);
});

t("a coach's email: coach_account, and the coach's password is not touched", async () => {
  const { ws, ownerId } = await makeWorkspace('Join E');
  const other = await makeWorkspace('Join E2');
  const { data: coach } = await admin.auth.admin.getUserById(other.ownerId);
  const coachEmail = coach.user!.email!;
  const { token } = await makeInvite(ws, ownerId, coachEmail);
  assertEquals(await (await join(token)).json(), { ok: false, reason: 'coach_account' });
  assert(await canSignIn(coachEmail, 'old-password-123'));
});

t('expired, unknown and malformed tokens', async () => {
  const { ws, ownerId } = await makeWorkspace('Join F');
  const to = email('expired');
  const { token } = await makeInvite(ws, ownerId, to, { expiredDaysAgo: 1 });
  assertEquals(await (await join(token)).json(), { ok: false, reason: 'expired' });
  assertEquals(await findUser(to), undefined, 'no account is created for an expired invite');
  assertEquals(await (await join(newToken())).json(), { ok: false, reason: 'not_found' });
  const bad = await join('short');
  assertEquals(bad.status, 400);
  assertEquals(await bad.json(), { ok: false, reason: 'invalid_request' });
});

t('two taps on Join at once: exactly one succeeds and one account exists', async () => {
  const { ws, ownerId } = await makeWorkspace('Join G');
  const to = email('race');
  const { token } = await makeInvite(ws, ownerId, to);
  const results = await Promise.all([join(token), join(token), join(token)].map(async (r) => (await r).json()));
  assertEquals(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
  // The other taps get a "sign in instead" reason (which one depends on timing), never an error.
  for (const r of results.filter((r) => !r.ok)) assert(['account_exists', 'used'].includes(r.reason), JSON.stringify(r));
  const user = await findUser(to);
  assert(user);
  assertEquals(await membership(user.id), [{ workspace_id: ws, role: 'client' }]);
});

t('rejects a short password, a blank first name, bad JSON and other methods', async () => {
  const { ws, ownerId } = await makeWorkspace('Join H');
  const to = email('invalid');
  const { token } = await makeInvite(ws, ownerId, to);
  for (const extra of [{ password: '123456789' }, { password: 'x'.repeat(73) }, { firstName: '  ' }, { lastName: 'x'.repeat(101) }]) {
    const res = await join(token, extra);
    assertEquals(res.status, 400, JSON.stringify(extra));
    assertEquals(await res.json(), { ok: false, reason: 'invalid_request' });
  }
  assertEquals((await call('{not json')).status, 400);
  assertEquals((await call(null, 'GET')).status, 405);
  assertEquals(await findUser(to), undefined, 'nothing was created');
});

t('age gate: under 18 is refused with no account; a missing date or unticked box is an invalid request', async () => {
  const { ws, ownerId } = await makeWorkspace('Join M');
  const to = email('young');
  const { token, inviteId } = await makeInvite(ws, ownerId, to);
  assertEquals(await (await join(token, { dateOfBirth: yearsAgo(17) })).json(), { ok: false, reason: 'under_18' });
  assertEquals(await findUser(to), undefined, 'no account is created for someone under 18');
  for (const extra of [{ dateOfBirth: undefined }, { dateOfBirth: '1990-02-31' }, { dateOfBirth: '07/03/1990' }, { adult: false }, { adult: undefined }]) {
    const res = await join(token, extra);
    assertEquals(res.status, 400, JSON.stringify(extra));
    assertEquals(await res.json(), { ok: false, reason: 'invalid_request' });
  }
  const { data } = await admin.from('client_invites').select('accepted_at').eq('id', inviteId).single();
  assertEquals(data?.accepted_at, null, 'the invite stays open');
  // Exactly 18 today joins.
  assertEquals(await (await join(token, { dateOfBirth: yearsAgo(18) })).json(), { ok: true, email: to });
});

t('an app from before the age gate (no date of birth and no tick): joins, marked dob_pending, no date stored', async () => {
  const { ws, ownerId } = await makeWorkspace('Join N');
  const to = email('legacy');
  const { token } = await makeInvite(ws, ownerId, to);
  assertEquals(await (await join(token, { dateOfBirth: undefined, adult: undefined })).json(), { ok: true, email: to });
  const user = await findUser(to);
  assert(user);
  assertEquals(user.app_metadata?.dob_pending, true, 'Today keeps asking for the date of birth');
  const { data: profile } = await admin.from('profiles').select('date_of_birth').eq('id', user.id).single();
  assertEquals(profile, { date_of_birth: null });
  assertEquals(await membership(user.id), [{ workspace_id: ws, role: 'client' }]);
});

t('only one of date of birth and tick is an invalid request (both are sent by any app with the form)', async () => {
  const { ws, ownerId } = await makeWorkspace('Join O');
  const to = email('half');
  const { token } = await makeInvite(ws, ownerId, to);
  for (const extra of [{ dateOfBirth: undefined }, { adult: undefined }, { dateOfBirth: undefined, adult: false }]) {
    const res = await join(token, extra);
    assertEquals(res.status, 400, JSON.stringify(extra));
    assertEquals(await res.json(), { ok: false, reason: 'invalid_request' });
  }
  assertEquals(await findUser(to), undefined, 'nothing was created');
});

t('with the form: a joined account is not marked dob_pending', async () => {
  const { ws, ownerId } = await makeWorkspace('Join P');
  const to = email('form');
  const { token } = await makeInvite(ws, ownerId, to);
  assertEquals((await (await join(token)).json()).ok, true);
  assertEquals((await findUser(to))?.app_metadata?.dob_pending, undefined);
});

/** A fresh service-role client whose Auth admin calls can be patched for one test. */
function patchableAdmin() {
  return createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
}

t('a regular sign-up lands between our lookup and createUser: takes the unconfirmed path instead', async () => {
  const { ws, ownerId } = await makeWorkspace('Join I');
  const to = email('between');
  const { token } = await makeInvite(ws, ownerId, to);
  const patched = patchableAdmin();
  const realCreate = patched.auth.admin.createUser.bind(patched.auth.admin);
  let first = true;
  patched.auth.admin.createUser = async (attrs) => {
    if (first) {
      first = false;
      // Someone signs up the normal way (unconfirmed) a moment before our createUser runs.
      await makeUser(to, { confirmed: false, password: 'squatter-pass-1' });
    }
    return realCreate(attrs);
  };
  const res = await createHandler({ supabaseAdmin: patched })(
    new Request('http://localhost/accept-invite', {
      method: 'POST',
      body: JSON.stringify({ token, password: PASSWORD, firstName: 'Sam', lastName: 'Lee', dateOfBirth: DOB, adult: true }),
    }),
  );
  assertEquals(await res.json(), { ok: true, email: to });
  assert(await canSignIn(to, PASSWORD));
  assert(!(await canSignIn(to, 'squatter-pass-1')));
});

t('two taps on Join for an unconfirmed account: one joins, the other is sent to sign in, the password works', async () => {
  const { ws, ownerId } = await makeWorkspace('Join J');
  const to = email('unconfirmed-race');
  const userId = await makeUser(to, { confirmed: false, password: 'squatter-pass-1' });
  const { token } = await makeInvite(ws, ownerId, to);
  const results = await Promise.all([join(token), join(token)].map(async (r) => (await r).json()));
  assertEquals(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
  for (const r of results.filter((r) => !r.ok)) assert(['account_exists', 'used'].includes(r.reason), JSON.stringify(r));
  assert(await canSignIn(to, PASSWORD));
  assertEquals(await membership(userId), [{ workspace_id: ws, role: 'client' }]);
});

/**
 * An admin client on the real database whose next date of birth save or accept_invite_for call sends values Postgres
 * itself refuses. The refusal, the undo and the delete trigger that follow are all real, nothing is stubbed.
 */
function adminRefusedOnce(what: { dateOfBirth: string } | { accept: Record<string, string> }) {
  const patched = patchableAdmin();
  let armed = true;
  if ('dateOfBirth' in what) {
    const realFrom = patched.from.bind(patched);
    patched.from = ((table: string) => {
      const query = realFrom(table);
      if (table === 'profiles' && armed) {
        armed = false;
        const realUpdate = query.update.bind(query);
        query.update = ((values: Record<string, unknown>) =>
          realUpdate({ ...values, date_of_birth: what.dateOfBirth })) as typeof query.update;
      }
      return query;
    }) as typeof patched.from;
  } else {
    const realRpc = patched.rpc.bind(patched);
    patched.rpc = ((fn: string, args: Record<string, unknown>) => {
      if (fn !== 'accept_invite_for' || !armed) return realRpc(fn, args);
      armed = false;
      return realRpc(fn, { ...args, ...what.accept });
    }) as typeof patched.rpc;
  }
  return patched;
}
const joinWith = (client: SupabaseClient, token: string) =>
  createHandler({ supabaseAdmin: client })(
    new Request('http://localhost/accept-invite', {
      method: 'POST',
      body: JSON.stringify({ token, password: PASSWORD, firstName: 'Sam', lastName: 'Lee', dateOfBirth: DOB, adult: true }),
    }),
  );
async function linkStatus(token: string) {
  const { data, error } = await admin.rpc('invite_for_join', { token }).single<{ status: string }>();
  if (error) throw error;
  return data.status;
}
async function invitesTo(address: string) {
  const { data, error } = await admin.from('client_invites').select('id').eq('email', address);
  if (error) throw error;
  return data.map((i) => i.id as string).sort();
}

for (const [step, refusal] of [
  ['saving the date of birth fails', { dateOfBirth: '1890-01-01' }],
  ['accepting the invite fails', { accept: { p_invite_id: 'not-a-uuid' } }],
  ['accepting the invite is refused', { accept: { p_user_id: crypto.randomUUID() } }],
] as const) {
  t(`${step}: the account is undone, the same link still joins, another coach's invite survives`, async () => {
    const { ws, ownerId } = await makeWorkspace('Join Q');
    const other = await makeWorkspace('Join Q2');
    const to = email('retry');
    const { token, inviteId } = await makeInvite(ws, ownerId, to);
    const otherInvite = await makeInvite(other.ws, other.ownerId, to);

    assertEquals((await joinWith(adminRefusedOnce(refusal), token)).status, 500);
    assertEquals(await findUser(to), undefined, 'no account is left behind');
    assertEquals(
      { link: await linkStatus(token), otherCoach: await linkStatus(otherInvite.token) },
      { link: 'valid', otherCoach: 'valid' },
      'both links still open',
    );

    assertEquals(await (await join(token)).json(), { ok: true, email: to });
    const user = await findUser(to);
    assert(user);
    assertEquals(await membership(user.id), [{ workspace_id: ws, role: 'client' }]);
    assertEquals(await linkStatus(token), 'used');
    assertEquals(await linkStatus(otherInvite.token), 'valid');

    // Really deleting the account still erases every invite to the address: the used one and the other coach's open one.
    assertEquals(await invitesTo(to), [inviteId, otherInvite.inviteId].sort());
    const { error } = await admin.auth.admin.deleteUser(user.id);
    assertEquals(error, null);
    assertEquals(await invitesTo(to), []);
  });
}

t('an invite cancelled or expired while the join runs does not come back', async () => {
  const { ws, ownerId } = await makeWorkspace('Join R');
  for (const change of ['cancelled', 'expired'] as const) {
    const to = email(change);
    const { token, inviteId } = await makeInvite(ws, ownerId, to);
    const patched = patchableAdmin();
    const realRpc = patched.rpc.bind(patched);
    patched.rpc = ((fn: string, args: Record<string, unknown>) => {
      if (fn !== 'accept_invite_for') return realRpc(fn, args);
      const invite = admin.from('client_invites');
      // One clock reading for both dates: two can be a millisecond apart, and an invite may last 14 days at most.
      const now = Date.now();
      const past = (days: number) => new Date(now - days * DAY).toISOString();
      return (async () => {
        const { error } = await (change === 'cancelled'
          ? invite.delete().eq('id', inviteId)
          : invite.update({ sent_at: past(15), expires_at: past(1) }).eq('id', inviteId));
        if (error) throw error;
        return await realRpc(fn, args);
      })();
    }) as unknown as typeof patched.rpc;
    const gone = change === 'cancelled' ? 'not_found' : 'expired';
    assertEquals(await (await joinWith(patched, token)).json(), { ok: false, reason: gone });
    assertEquals(await linkStatus(token), gone);
    assertEquals(await findUser(to), undefined);
  }
});

t('if the invites cannot be protected first, the account stays and signing in is offered', async () => {
  const { ws, ownerId } = await makeWorkspace('Join S');
  const to = email('kept');
  const { token } = await makeInvite(ws, ownerId, to);
  const patched = adminRefusedOnce({ accept: { p_invite_id: 'not-a-uuid' } });
  patched.auth.admin.updateUserById = () =>
    Promise.resolve({ data: { user: null }, error: Object.assign(new Error('down'), { status: 500 }) }) as never;
  assertEquals((await joinWith(patched, token)).status, 500);
  assertEquals(await linkStatus(token), 'valid');
  assertEquals(await (await join(token)).json(), { ok: false, reason: 'account_exists' });
  assert(await canSignIn(to, PASSWORD));
});

/** accept_invite_for really runs and commits, then its reply is lost on the way back. */
function adminReplyLost() {
  const patched = patchableAdmin();
  const realRpc = patched.rpc.bind(patched);
  patched.rpc = ((fn: string, args: Record<string, unknown>) =>
    fn !== 'accept_invite_for'
      ? realRpc(fn, args)
      : (async () => {
        await realRpc(fn, args);
        return { data: null, error: { message: 'TypeError: fetch failed' } };
      })()) as unknown as typeof patched.rpc;
  return patched;
}

t('the accept went through but its reply was lost: a successful join, the account stays linked', async () => {
  const { ws, ownerId } = await makeWorkspace('Join T');
  const to = email('lost-reply');
  const { token } = await makeInvite(ws, ownerId, to);
  assertEquals(await (await joinWith(adminReplyLost(), token)).json(), { ok: true, email: to });
  const user = await findUser(to);
  assert(user, 'the joined account is still there');
  assertEquals(await membership(user.id), [{ workspace_id: ws, role: 'client' }]);
  assert(await canSignIn(to, PASSWORD));
});

t('if it cannot tell whether the join went through, the account stays', async () => {
  const { ws, ownerId } = await makeWorkspace('Join U');
  const to = email('unknown');
  const { token } = await makeInvite(ws, ownerId, to);
  const patched = adminReplyLost();
  const realFrom = patched.from.bind(patched);
  // A table that does not exist: Postgres refuses the check itself.
  patched.from = ((table: string) => realFrom(table === 'workspace_members' ? 'no_such_table' : table)) as typeof patched.from;
  assertEquals((await joinWith(patched, token)).status, 500);
  const user = await findUser(to);
  assert(user, 'the joined account is still there');
  assertEquals(await membership(user.id), [{ workspace_id: ws, role: 'client' }]);
});

t('the date of birth did not save and the account stays: the app asks for the date later', async () => {
  const { ws, ownerId } = await makeWorkspace('Join V');
  // A new account whose address can't be released.
  const fresh = email('dob-kept');
  const first = await makeInvite(ws, ownerId, fresh);
  const patched = adminRefusedOnce({ dateOfBirth: '1890-01-01' });
  const realUpdate = patched.auth.admin.updateUserById.bind(patched.auth.admin);
  patched.auth.admin.updateUserById = (id, attrs) =>
    attrs.email
      ? (Promise.resolve({ data: { user: null }, error: Object.assign(new Error('down'), { status: 500 }) }) as never)
      : realUpdate(id, attrs);
  assertEquals((await joinWith(patched, first.token)).status, 500);
  assertEquals((await findUser(fresh))?.app_metadata?.dob_pending, true);
  assertEquals(await linkStatus(first.token), 'valid');

  // An unconfirmed account that was taken over is never deleted. Its first profile update is the name, so refuse the second.
  const taken = email('dob-taken');
  await makeUser(taken, { confirmed: false });
  const second = await makeInvite(ws, ownerId, taken);
  const refusing = patchableAdmin();
  const realFrom = refusing.from.bind(refusing);
  refusing.from = ((table: string) => {
    const query = realFrom(table);
    const update = query.update.bind(query);
    query.update = ((v: Record<string, unknown>) =>
      update('date_of_birth' in v ? { ...v, date_of_birth: '1890-01-01' } : v)) as typeof query.update;
    return query;
  }) as typeof refusing.from;
  assertEquals((await joinWith(refusing, second.token)).status, 500);
  assertEquals((await findUser(taken))?.app_metadata?.dob_pending, true);
});

t('the delete fails: the log names the account id and nothing else about the person', async () => {
  const { ws, ownerId } = await makeWorkspace('Join W');
  const to = email('undeleted');
  const { token } = await makeInvite(ws, ownerId, to);
  const patched = adminRefusedOnce({ accept: { p_invite_id: 'not-a-uuid' } });
  let id = '';
  patched.auth.admin.deleteUser = (userId: string) => {
    id = userId;
    const error = Object.assign(new Error(`could not delete ${to} (Sam Lee)`), { code: 'unexpected_failure', status: 500 });
    return Promise.resolve({ data: { user: null }, error }) as never;
  };
  const logged: string[] = [];
  const realError = console.error;
  console.error = (...a: unknown[]) => void logged.push(a.map(String).join(' '));
  try {
    assertEquals((await joinWith(patched, token)).status, 500);
  } finally {
    console.error = realError;
    if (id) await admin.auth.admin.deleteUser(id);
  }
  const line = logged.find((l) => l.includes(id));
  assert(id && line, `the account id is logged: ${JSON.stringify(logged)}`);
  assert(!/@|Sam|Lee/.test(logged.join(' ')), JSON.stringify(logged));
  assertEquals(await linkStatus(token), 'valid');
});

t('a password Auth refuses comes back as weak_password, not a generic error', async () => {
  const { ws, ownerId } = await makeWorkspace('Join K');
  const to = email('weak');
  await makeUser(to, { confirmed: false });
  const { token } = await makeInvite(ws, ownerId, to);
  const patched = patchableAdmin();
  // Hosted projects can require more than our 10 characters; simulate Auth refusing the password.
  patched.auth.admin.updateUserById = () =>
    Promise.resolve({
      data: { user: null },
      error: Object.assign(new Error('Password is known to be weak'), { code: 'weak_password', status: 422 }),
    }) as never;
  const res = await createHandler({ supabaseAdmin: patched })(
    new Request('http://localhost/accept-invite', {
      method: 'POST',
      body: JSON.stringify({ token, password: PASSWORD, firstName: 'Sam', lastName: 'Lee', dateOfBirth: DOB, adult: true }),
    }),
  );
  assertEquals(await res.json(), { ok: false, reason: 'weak_password' });
});

t('a password over 72 bytes is refused up front', async () => {
  const { ws, ownerId } = await makeWorkspace('Join L');
  const to = email('bytes');
  const { token } = await makeInvite(ws, ownerId, to);
  const res = await join(token, { password: 'é'.repeat(37) });
  assertEquals(res.status, 400);
  assertEquals(await findUser(to), undefined);
});

// ---------- The agreement (optional) ----------

const AGREEMENT = {
  terms: CURRENT_AGREEMENT_VERSIONS.terms,
  privacy: CURRENT_AGREEMENT_VERSIONS.privacy,
  health_data: CURRENT_AGREEMENT_VERSIONS.health_data,
};
async function agreements(userId: string) {
  const { data, error } = await admin
    .from('user_agreements')
    .select('kind, version, source')
    .eq('user_id', userId)
    .order('kind');
  if (error) throw error;
  return data;
}
async function inviteOpen(inviteId: string) {
  const { data } = await admin.from('client_invites').select('accepted_at').eq('id', inviteId).single();
  return data?.accepted_at === null;
}
/** A handler whose agreement save fails; everything else is real. */
function handlerWithFailingSave() {
  const patched = patchableAdmin();
  const realRpc = patched.rpc.bind(patched);
  patched.rpc = ((name: string, args: never) =>
    name === 'record_agreements_for'
      ? Promise.resolve({ data: null, error: { message: 'connection lost' } })
      : realRpc(name, args)) as never;
  return createHandler({ supabaseAdmin: patched });
}
const joinBody = (token: string) =>
  new Request('http://localhost/accept-invite', {
    method: 'POST',
    body: JSON.stringify({
      token, password: PASSWORD, firstName: 'Sam', lastName: 'Lee', dateOfBirth: DOB, adult: true, agreement: AGREEMENT,
    }),
  });

t('with an agreement: joins, and the three texts are saved with their versions', async () => {
  const { ws, ownerId } = await makeWorkspace('Agree A');
  const to = email('agree');
  const { token } = await makeInvite(ws, ownerId, to);
  assertEquals(await (await join(token, { agreement: AGREEMENT })).json(), { ok: true, email: to });
  const user = await findUser(to);
  assert(user);
  assertEquals(await agreements(user.id), [
    { kind: 'health_data', version: AGREEMENT.health_data, source: 'join' },
    { kind: 'privacy', version: AGREEMENT.privacy, source: 'join' },
    { kind: 'terms', version: AGREEMENT.terms, source: 'join' },
  ]);
  assertEquals(await membership(user.id), [{ workspace_id: ws, role: 'client' }]);
});

t('without an agreement (an older app): joins as before, nothing saved', async () => {
  const { ws, ownerId } = await makeWorkspace('Agree B');
  const to = email('no-agree');
  const { token } = await makeInvite(ws, ownerId, to);
  assertEquals(await (await join(token)).json(), { ok: true, email: to });
  assertEquals(await agreements((await findUser(to))!.id), []);
});

t('a bad agreement is an invalid request: no account, and the invite stays open', async () => {
  const { ws, ownerId } = await makeWorkspace('Agree C');
  const to = email('bad-agree');
  const { token, inviteId } = await makeInvite(ws, ownerId, to);
  for (const agreement of [
    null,
    {},
    { terms: AGREEMENT.terms, privacy: AGREEMENT.privacy },
    { ...AGREEMENT, health_data: false },
    { ...AGREEMENT, refunds: CURRENT_AGREEMENT_VERSIONS.refunds },
    { ...AGREEMENT, terms: 'never-published' },
  ]) {
    const res = await join(token, { agreement });
    assertEquals(res.status, 400, JSON.stringify(agreement));
    assertEquals(await res.json(), { ok: false, reason: 'invalid_request' });
  }
  assertEquals(await findUser(to), undefined);
  assert(await inviteOpen(inviteId));
});

t('an unknown version never touches an unconfirmed account', async () => {
  const { ws, ownerId } = await makeWorkspace('Agree D');
  const to = email('bad-unconfirmed');
  await makeUser(to, { confirmed: false });
  const { token } = await makeInvite(ws, ownerId, to);
  assertEquals((await join(token, { agreement: { ...AGREEMENT, terms: 'never-published' } })).status, 400);
  assert(!(await findUser(to))?.email_confirmed_at);
});

t('a confirmed account: account_exists, and no agreement is saved for it', async () => {
  const { ws, ownerId } = await makeWorkspace('Agree E');
  const to = email('exists-agree');
  const userId = await makeUser(to);
  const { token } = await makeInvite(ws, ownerId, to);
  assertEquals(await (await join(token, { agreement: AGREEMENT })).json(), { ok: false, reason: 'account_exists' });
  assertEquals(await agreements(userId), []);
});

t('the save fails for a new account: still joins (the app asks later), nothing half-saved', async () => {
  const { ws, ownerId } = await makeWorkspace('Agree F');
  const to = email('save-fails');
  const { token, inviteId } = await makeInvite(ws, ownerId, to);
  assertEquals(await (await handlerWithFailingSave()(joinBody(token))).json(), { ok: true, email: to });
  const user = await findUser(to);
  assert(user);
  assert(await canSignIn(to, PASSWORD));
  assertEquals(await membership(user.id), [{ workspace_id: ws, role: 'client' }]);
  assertEquals(await agreements(user.id), []);
  assert(!(await inviteOpen(inviteId)));
});

t('the save fails for an unconfirmed account: still joins', async () => {
  const { ws, ownerId } = await makeWorkspace('Agree G');
  const to = email('save-fails-unconfirmed');
  const userId = await makeUser(to, { confirmed: false });
  const { token } = await makeInvite(ws, ownerId, to);
  assertEquals(await (await handlerWithFailingSave()(joinBody(token))).json(), { ok: true, email: to });
  assert(await canSignIn(to, PASSWORD));
  assertEquals(await membership(userId), [{ workspace_id: ws, role: 'client' }]);
  assertEquals(await agreements(userId), []);
});

t('an unconfirmed account and two taps at once: one joins, each text is saved once', async () => {
  const { ws, ownerId } = await makeWorkspace('Agree H');
  const to = email('agree-race');
  const userId = await makeUser(to, { confirmed: false });
  const { token } = await makeInvite(ws, ownerId, to);
  const both = [join(token, { agreement: AGREEMENT }), join(token, { agreement: AGREEMENT })];
  const results = await Promise.all(both.map(async (r) => (await r).json()));
  assertEquals(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
  for (const r of results.filter((r) => !r.ok)) assert(['account_exists', 'used'].includes(r.reason), JSON.stringify(r));
  assertEquals((await agreements(userId)).length, 3);
});

Deno.test('a database error is logged by its code and message, never the row or the bad value', () => {
  assertEquals(
    errorText({ code: '23505', message: 'duplicate key value violates unique constraint "x_pkey"', details: 'Key (email)=(a@b.c)' }),
    '23505 duplicate key value violates unique constraint "x_pkey"',
  );
  assertEquals(errorText({ code: '22008', message: 'date/time field value out of range: "1990-02-31"' }), '22008 date/time field value out of range: "…"');
  assertEquals(errorText(new Error('no row')), 'no row');
  assertEquals(errorText({}), 'unknown error');
  assertEquals(errorText('text'), 'text');
});
