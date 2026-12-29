import { assert, assertEquals } from '@std/assert';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHandler } from './index.ts';
import { EMAIL_LAYOUT_START, selfInviteMessage } from '@caltracker/shared';
import type { Mailer } from './mailer.ts';
import { vouchForSession } from '../_shared/coach-session.test-helper.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const PASSWORD = 'test-password-123';
const DAY = 24 * 60 * 60 * 1000;

const admin: SupabaseClient = createClient(URL_, SERVICE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

interface Sent {
  to: string;
  subject: string;
  html: string;
  text: string;
}
function fakeMailer(failFor: string[] = []) {
  const sent: Sent[] = [];
  const mailer: Mailer = {
    send(msg) {
      if (failFor.includes(msg.to))
        return Promise.reject(new Error('smtp down'));
      sent.push(msg);
      return Promise.resolve();
    },
  };
  return { mailer, sent };
}

const uid = () => crypto.randomUUID().slice(0, 8);
const userIds: string[] = [];
const workspaceIds: string[] = [];

async function makeUser(label: string, firstName: string, lastName: string) {
  const email = `${label}-${uid()}@test.local`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { first_name: firstName, last_name: lastName },
  });
  if (error) throw error;
  userIds.push(data.user.id);
  return { id: data.user.id, email };
}
async function makeWorkspace(ownerId: string, name: string) {
  const { data, error } = await admin
    .from('workspaces')
    .insert({ name })
    .select('id')
    .single();
  if (error) throw error;
  workspaceIds.push(data.id);
  const m = await admin
    .from('workspace_members')
    .insert({ workspace_id: data.id, user_id: ownerId, role: 'owner' });
  if (m.error) throw m.error;
  return data.id as string;
}
async function addClient(ws: string, userId: string) {
  const { error } = await admin
    .from('workspace_members')
    .insert({ workspace_id: ws, user_id: userId, role: 'client' });
  if (error) throw error;
}
async function jwtFor(email: string) {
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({
    email,
    password: PASSWORD,
  });
  if (error) throw error;
  // Coaches act through a session the website vouched for after two-step (database two-step).
  await vouchForSession(admin, data.session.access_token);
  return data.session.access_token;
}

async function setup() {
  const coachA = await makeUser('coacha', 'Demo', 'Coach');
  const coachB = await makeUser('coachb', 'Other', 'Coach');
  const wsA = await makeWorkspace(coachA.id, 'Workspace A');
  const wsB = await makeWorkspace(coachB.id, 'Workspace B');
  const jwt = await jwtFor(coachA.email);
  return { coachA, coachB, wsA, wsB, jwt };
}

function call(
  handler: (r: Request) => Promise<Response>,
  body: unknown,
  jwt?: string,
) {
  return handler(
    new Request('http://localhost/send-invite', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(jwt ? { authorization: `Bearer ${jwt}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}
function handlerWith(mailer: Mailer) {
  return createHandler({
    mailer,
    supabaseAdmin: admin,
    supabaseUrl: URL_,
    anonKey: ANON,
    publicSiteUrl: 'http://site.test',
  });
}
async function openInvites(ws: string) {
  const { data, error } = await admin
    .from('client_invites')
    .select('*')
    .eq('workspace_id', ws)
    .is('accepted_at', null);
  if (error) throw error;
  return data;
}

async function cleanup() {
  for (const ws of workspaceIds.splice(0))
    await admin.from('workspaces').delete().eq('id', ws);
  for (const id of userIds.splice(0)) await admin.auth.admin.deleteUser(id);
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

t('new invite is sent, stored with 14-day expiry and emailed', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const res = await call(
    handlerWith(mailer),
    {
      workspaceId: wsA,
      invites: [{ email: 'New@X.com', firstName: ' Sam ', lastName: ' Lee ' }],
    },
    jwt,
  );
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.results, [{ email: 'new@x.com', status: 'sent' }]);
  const rows = await openInvites(wsA);
  assertEquals(rows.length, 1);
  assertEquals([rows[0].first_name, rows[0].last_name, rows[0].full_name], ['Sam', 'Lee', 'Sam Lee']);
  const diff = new Date(rows[0].expires_at).getTime() - Date.now();
  assert(Math.abs(diff - 14 * DAY) < 60_000, `expiry off: ${diff}`);
  assertEquals(sent.length, 1);
  assertEquals(sent[0].subject, 'Demo Coach invited you to Sovafit');
  // Greets the client by first name only.
  assert(sent[0].text.startsWith('Hi Sam,\n'), sent[0].text);
  // Under the Sovafit logo header (packages/shared/src/email/brand.ts).
  assert(sent[0].html.startsWith(`${EMAIL_LAYOUT_START}<p>Hi Sam,</p>`), sent[0].html);
  assert(sent[0].text.includes('/invite/'));
  const token = sent[0].text.match(/\/invite\/([A-Za-z0-9_-]+)/)![1];
  const { data } = await admin.rpc('get_invite_preview', { token });
  assertEquals(data[0].status, 'valid');
  assertEquals(data[0].workspace_name, 'Workspace A');
  assertEquals([data[0].first_name, data[0].last_name], ['Sam', 'Lee']);
});

t('legacy { fullName } invites from the old dashboard still work (one release)', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const res = await call(
    handlerWith(mailer),
    {
      workspaceId: wsA,
      invites: [
        { email: 'legacy@x.com', fullName: ' Sam  van Lee ' },
        { email: 'both@x.com', fullName: 'Ignored Name', firstName: 'Kept', lastName: 'Name' },
      ],
    },
    jwt,
  );
  assertEquals(res.status, 200);
  assertEquals((await res.json()).results, [
    { email: 'legacy@x.com', status: 'sent' },
    { email: 'both@x.com', status: 'sent' },
  ]);
  const rows = new Map((await openInvites(wsA)).map((r) => [r.email, r]));
  assertEquals([rows.get('legacy@x.com')!.first_name, rows.get('legacy@x.com')!.last_name], ['Sam', 'van Lee']);
  assertEquals([rows.get('both@x.com')!.first_name, rows.get('both@x.com')!.last_name], ['Kept', 'Name']);
  assert(sent.some((m) => m.to === 'legacy@x.com' && m.text.startsWith('Hi Sam,\n')));
});

async function backdateInvite(ws: string, minutesAgo: number) {
  const sent = new Date(Date.now() - minutesAgo * 60_000);
  const { error } = await admin
    .from('client_invites')
    .update({
      sent_at: sent.toISOString(),
      expires_at: new Date(sent.getTime() + 14 * DAY).toISOString(),
    })
    .eq('workspace_id', ws);
  if (error) throw error;
}

t('same email again after the cooldown is resent with a new token', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const h = handlerWith(mailer);
  const req = {
    workspaceId: wsA,
    invites: [{ email: 'again@x.com', firstName: 'Again' }],
  };
  await call(h, req, jwt);
  await backdateInvite(wsA, 3);
  const before = (await openInvites(wsA))[0];
  assertEquals([before.first_name, before.last_name], ['Again', '']);
  // A resend also stores the name the coach entered this time.
  const res = await call(
    h,
    { ...req, invites: [{ email: 'again@x.com', firstName: 'Agnes', lastName: 'Gain' }] },
    jwt,
  );
  assertEquals((await res.json()).results[0].status, 'resent');
  const rows = await openInvites(wsA);
  assertEquals(rows.length, 1);
  assertEquals([rows[0].first_name, rows[0].last_name], ['Agnes', 'Gain']);
  assert(sent[1].text.startsWith('Hi Agnes,'), sent[1].text);
  assert(rows[0].token_hash !== before.token_hash);
  assert(new Date(rows[0].expires_at) >= new Date(before.expires_at));
  assertEquals(sent.length, 2);
});

t('resend within 2 minutes keeps the token and sends nothing', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const h = handlerWith(mailer);
  const req = {
    workspaceId: wsA,
    invites: [{ email: 'double@x.com', firstName: 'Double' }],
  };
  await call(h, req, jwt);
  const before = (await openInvites(wsA))[0];
  const res = await call(h, req, jwt);
  const r = (await res.json()).results[0];
  assertEquals(r.status, 'resent');
  assert(String(r.message).includes('Already sent'));
  const rows = await openInvites(wsA);
  assertEquals(rows.length, 1);
  assertEquals(rows[0].token_hash, before.token_hash);
  assertEquals(rows[0].sent_at, before.sent_at);
  assertEquals(sent.length, 1);
});

t('a failed send does not block an immediate resend', async () => {
  const { wsA, jwt } = await setup();
  let fail = true;
  const sent: string[] = [];
  const mailer: Mailer = {
    send(msg) {
      if (fail) return Promise.reject(new Error('down'));
      sent.push(msg.to);
      return Promise.resolve();
    },
  };
  const h = handlerWith(mailer);
  const req = {
    workspaceId: wsA,
    invites: [{ email: 'retry@x.com', firstName: 'Retry' }],
  };
  assertEquals((await (await call(h, req, jwt)).json()).results[0].status, 'error');
  fail = false;
  assertEquals((await (await call(h, req, jwt)).json()).results[0].status, 'resent');
  assertEquals(sent, ['retry@x.com']);
});

t('stops at the time budget: later rows are error and untouched', async () => {
  const { wsA, jwt } = await setup();
  let clock = 0;
  const sent: string[] = [];
  const mailer: Mailer = {
    send(msg) {
      sent.push(msg.to);
      clock += 100;
      return Promise.resolve();
    },
  };
  const handler = createHandler({
    mailer,
    supabaseAdmin: admin,
    supabaseUrl: URL_,
    anonKey: ANON,
    publicSiteUrl: 'http://site.test',
    budgetMs: 250,
    now: () => clock,
  });
  const res = await call(
    handler,
    {
      workspaceId: wsA,
      invites: ['b1', 'b2', 'b3', 'b4', 'b5'].map((n) => ({
        email: `${n}@x.com`,
        firstName: n,
      })),
    },
    jwt,
  );
  const results = (await res.json()).results;
  assertEquals(
    results.map((r: { status: string }) => r.status),
    ['sent', 'sent', 'sent', 'error', 'error'],
  );
  assertEquals(results[3].message, 'Not sent — add this client again');
  assertEquals(sent.length, 3);
  assertEquals((await openInvites(wsA)).length, 3);
});

t('coach of A cannot invite into workspace B (403)', async () => {
  const { wsB, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const res = await call(
    handlerWith(mailer),
    {
      workspaceId: wsB,
      invites: [{ email: 'x@x.com', firstName: 'X' }],
    },
    jwt,
  );
  assertEquals(res.status, 403);
  await res.body?.cancel();
  assertEquals((await openInvites(wsB)).length, 0);
  assertEquals(sent.length, 0);
});

// Admins (admin dashboard, "Resend invite"). The caller's admin_can_invite RPC is mocked here: a real aal2 session
// needs TOTP sign-in, and admin_can_invite itself (roles, aal2, which emails, audit) is covered by
// supabase/tests/admin_invite_check.test.sql. Everything else (is_coach_of, the tables) is the real local stack.
type RpcResult = { data: unknown; error: { code: string; message: string } | null };
function adminRpcMocked(result: RpcResult, calls: unknown[]) {
  return (authHeader: string): SupabaseClient => {
    const real = createClient(URL_, ANON, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const realRpc = real.rpc.bind(real);
    const rpc = (fn: string, args?: Record<string, unknown>) => {
      if (fn !== 'admin_can_invite') return realRpc(fn, args);
      calls.push(args);
      return Promise.resolve(result);
    };
    return Object.assign(real, { rpc: rpc as unknown as SupabaseClient['rpc'] });
  };
}
function adminHandler(mailer: Mailer, result: RpcResult, calls: unknown[]) {
  return createHandler({
    mailer,
    supabaseAdmin: admin,
    supabaseUrl: URL_,
    anonKey: ANON,
    publicSiteUrl: 'http://site.test',
    createCallerClient: adminRpcMocked(result, calls),
  });
}

t('admin caller can resend for any workspace', async () => {
  const { coachB, wsB } = await setup();
  const support = await makeUser('support', 'Sue', 'Port');
  const { mailer, sent } = fakeMailer();
  // Bob (coach of B) invited someone; the link expired, so support resends it and also invites a moved client.
  await call(
    handlerWith(mailer),
    { workspaceId: wsB, invites: [{ email: 'stuck@x.com', firstName: 'Stuck', lastName: 'Person' }] },
    await jwtFor(coachB.email),
  );
  await backdateInvite(wsB, 3);
  const before = (await openInvites(wsB))[0];
  const calls: unknown[] = [];
  const res = await call(
    adminHandler(mailer, { data: true, error: null }, calls),
    {
      workspaceId: wsB,
      invites: [
        { email: 'stuck@x.com', firstName: 'Stuck', lastName: 'Person' },
        { email: 'moved@x.com', firstName: 'Moved', lastName: 'Client' },
      ],
    },
    await jwtFor(support.email),
  );
  assertEquals(res.status, 200);
  assertEquals((await res.json()).results, [
    { email: 'stuck@x.com', status: 'resent' },
    { email: 'moved@x.com', status: 'sent' },
  ]);
  assertEquals(calls, [{ p_workspace_id: wsB, p_emails: ['stuck@x.com', 'moved@x.com'] }]);
  const rows = new Map((await openInvites(wsB)).map((r) => [r.email, r]));
  assert(rows.get('stuck@x.com')!.token_hash !== before.token_hash, 'the link is renewed');
  // Same rules as a coach's send: 14-day expiry, and the invite belongs to the workspace owner, not the admin.
  const diff = new Date(rows.get('moved@x.com')!.expires_at).getTime() - Date.now();
  assert(Math.abs(diff - 14 * DAY) < 60_000, `expiry off: ${diff}`);
  assertEquals(rows.get('moved@x.com')!.created_by, coachB.id);
  assertEquals(sent.length, 3);
  // The email names the coach, never the support person.
  assertEquals(sent[1].subject, 'Other Coach invited you to Sovafit');
  assertEquals(sent[2].subject, 'Other Coach invited you to Sovafit');
});

t('admin caller still gets the 2-minute cooldown', async () => {
  const { coachB, wsB } = await setup();
  const support = await makeUser('support', 'Sue', 'Port');
  const { mailer, sent } = fakeMailer();
  const req = { workspaceId: wsB, invites: [{ email: 'fresh@x.com', firstName: 'Fresh' }] };
  await call(handlerWith(mailer), req, await jwtFor(coachB.email));
  const before = (await openInvites(wsB))[0];
  const res = await call(adminHandler(mailer, { data: true, error: null }, []), req, await jwtFor(support.email));
  const r = (await res.json()).results[0];
  assertEquals(r.status, 'resent');
  assert(String(r.message).includes('Already sent'));
  assertEquals((await openInvites(wsB))[0].token_hash, before.token_hash);
  assertEquals(sent.length, 1);
});

t('aal1 admin is refused 403', async () => {
  const { wsB } = await setup();
  const support = await makeUser('support', 'Sue', 'Port');
  const { mailer, sent } = fakeMailer();
  // admin_can_invite raises 42501 for an admin who skipped two-step.
  const res = await call(
    adminHandler(mailer, { data: null, error: { code: '42501', message: 'admin: not authorised' } }, []),
    { workspaceId: wsB, invites: [{ email: 'x@x.com', firstName: 'X' }] },
    await jwtFor(support.email),
  );
  assertEquals(res.status, 403);
  await res.body?.cancel();
  assertEquals((await openInvites(wsB)).length, 0);
  assertEquals(sent.length, 0);
});

t('admin check failing for another reason is still 403 for a non-coach', async () => {
  const { wsB } = await setup();
  const support = await makeUser('support', 'Sue', 'Port');
  const { mailer, sent } = fakeMailer();
  const res = await call(
    adminHandler(mailer, { data: null, error: { code: '08006', message: 'connection failure' } }, []),
    { workspaceId: wsB, invites: [{ email: 'x@x.com', firstName: 'X' }] },
    await jwtFor(support.email),
  );
  assertEquals(res.status, 403);
  await res.body?.cancel();
  assertEquals(sent.length, 0);
});

t('non-coach non-admin still refused 403', async () => {
  const { wsB } = await setup();
  const someone = await makeUser('someone', 'Some', 'One');
  const { mailer, sent } = fakeMailer();
  // The real admin_can_invite: not an admin, so 42501.
  const res = await call(
    handlerWith(mailer),
    { workspaceId: wsB, invites: [{ email: 'x@x.com', firstName: 'X' }] },
    await jwtFor(someone.email),
  );
  assertEquals(res.status, 403);
  await res.body?.cancel();
  assertEquals((await openInvites(wsB)).length, 0);
  assertEquals(sent.length, 0);
});

t('missing Authorization header is 401', async () => {
  const { wsA } = await setup();
  const res = await call(handlerWith(fakeMailer().mailer), {
    workspaceId: wsA,
    invites: [{ email: 'x@x.com', firstName: 'X' }],
  });
  assertEquals(res.status, 401);
  await res.body?.cancel();
});

t('empty invites list is 400', async () => {
  const { wsA, jwt } = await setup();
  const res = await call(
    handlerWith(fakeMailer().mailer),
    { workspaceId: wsA, invites: [] },
    jwt,
  );
  assertEquals(res.status, 400);
  await res.body?.cancel();
});

t('existing client of this workspace is already_member, no email', async () => {
  const { wsA, jwt } = await setup();
  const c = await makeUser('client', 'Client', 'One');
  await addClient(wsA, c.id);
  const { mailer, sent } = fakeMailer();
  const res = await call(
    handlerWith(mailer),
    {
      workspaceId: wsA,
      invites: [{ email: c.email, firstName: 'C' }],
    },
    jwt,
  );
  assertEquals((await res.json()).results[0].status, 'already_member');
  assertEquals(sent.length, 0);
  assertEquals((await openInvites(wsA)).length, 0);
});

t('client of another coach: invite created and emailed, and the coach is not told (L5)', async () => {
  const { wsA, wsB, jwt } = await setup();
  const c = await makeUser('client', 'Client', 'One');
  await addClient(wsB, c.id);
  const { mailer, sent } = fakeMailer();
  const res = await call(
    handlerWith(mailer),
    { workspaceId: wsA, invites: [{ email: c.email, firstName: 'C' }] },
    jwt,
  );
  // The same answer as for a stranger: the coach can't learn who trains with whom.
  assertEquals((await res.json()).results, [{ email: c.email, status: 'sent' }]);
  assertEquals((await openInvites(wsA)).length, 1);
  assertEquals(sent.length, 1);
});

t('admin caller is still told the person trains with another coach', async () => {
  const { coachA, wsA, wsB } = await setup();
  const c = await makeUser('client', 'Client', 'One');
  await addClient(wsB, c.id);
  const support = await makeUser('support', 'Sue', 'Port');
  const { mailer, sent } = fakeMailer();
  const res = await call(
    adminHandler(mailer, { data: true, error: null }, []),
    { workspaceId: wsA, invites: [{ email: c.email, firstName: 'C' }] },
    await jwtFor(support.email),
  );
  const r = (await res.json()).results[0];
  assertEquals(r.status, 'with_another_coach');
  assertEquals(
    r.message,
    "This person already trains with another coach on Sovafit. They'll need to leave that coach first.",
  );
  assertEquals((await openInvites(wsA))[0].created_by, coachA.id);
  assertEquals(sent.length, 1);
});

t('email of a coach of another workspace: same answer as anyone, a row, but no email (L5)', async () => {
  const { coachB, wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const h = handlerWith(mailer);
  const req = { workspaceId: wsA, invites: [{ email: coachB.email, firstName: 'B' }] };
  const res = await call(h, req, jwt);
  assertEquals((await res.json()).results, [{ email: coachB.email, status: 'sent' }]);
  // A pending invite exists, exactly as for a client's address, so the coach's list doesn't give it away either.
  assertEquals((await openInvites(wsA)).length, 1);
  assertEquals(sent.length, 0);
  // Resending looks the same too.
  await backdateInvite(wsA, 3);
  assertEquals((await (await call(h, req, jwt)).json()).results, [{ email: coachB.email, status: 'resent' }]);
  assertEquals(sent.length, 0);
});

t('admin caller is still told an email belongs to a coach', async () => {
  const { coachB, wsA } = await setup();
  const support = await makeUser('support', 'Sue', 'Port');
  const { mailer, sent } = fakeMailer();
  const res = await call(
    adminHandler(mailer, { data: true, error: null }, []),
    { workspaceId: wsA, invites: [{ email: coachB.email, firstName: 'B' }] },
    await jwtFor(support.email),
  );
  assertEquals((await res.json()).results, [{ email: coachB.email, status: 'is_coach' }]);
  assertEquals((await openInvites(wsA)).length, 0);
  assertEquals(sent.length, 0);
});

t('a coach of the same workspace is is_coach, no row, no email', async () => {
  const { wsA, jwt } = await setup();
  const staff = await makeUser('staff', 'Staff', 'Member');
  const m = await admin.from('workspace_members').insert({ workspace_id: wsA, user_id: staff.id, role: 'staff' });
  if (m.error) throw m.error;
  const { mailer, sent } = fakeMailer();
  const res = await call(
    handlerWith(mailer),
    { workspaceId: wsA, invites: [{ email: staff.email, firstName: 'S' }] },
    jwt,
  );
  assertEquals((await res.json()).results, [{ email: staff.email, status: 'is_coach' }]);
  assertEquals((await openInvites(wsA)).length, 0);
  assertEquals(sent.length, 0);
});

t('the 4th invite email to one address in a day is refused with a clear message (M1)', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const h = handlerWith(mailer);
  const req = { workspaceId: wsA, invites: [{ email: 'often@x.com', firstName: 'Often' }] };
  for (let i = 0; i < 3; i++) {
    const r = (await (await call(h, req, jwt)).json()).results[0];
    assertEquals(r.status, i === 0 ? 'sent' : 'resent');
    await backdateInvite(wsA, 3); // past the 2-minute cooldown
  }
  const before = (await openInvites(wsA))[0];
  const r = (await (await call(h, req, jwt)).json()).results[0];
  assertEquals(r, {
    email: 'often@x.com',
    status: 'error',
    message: 'This email has already been invited 3 times today. Try again tomorrow.',
  });
  assertEquals(sent.length, 3);
  // Refused before anything was written: the link already in their inbox still works.
  assertEquals((await openInvites(wsA))[0].token_hash, before.token_hash);
});

t('a workspace that used its 200 invite emails today gets a clear message (M1)', async () => {
  const { coachB, wsA, wsB, jwt } = await setup();
  // Use up the day's quota the way 200 sends would.
  for (let i = 0; i < 200; i++) {
    const { error } = await admin.rpc('take_invite_quota', { p_workspace_id: wsA, p_email: `bulk${i}@x.com` });
    if (error) throw error;
  }
  const { mailer, sent } = fakeMailer();
  const res = await call(
    handlerWith(mailer),
    {
      workspaceId: wsA,
      invites: [
        { email: 'late1@x.com', firstName: 'Late' },
        { email: 'late2@x.com', firstName: 'Later' },
      ],
    },
    jwt,
  );
  assertEquals(res.status, 200);
  const message = 'Daily invite limit reached (200 emails a day). Try again tomorrow.';
  assertEquals((await res.json()).results, [
    { email: 'late1@x.com', status: 'error', message },
    { email: 'late2@x.com', status: 'error', message },
  ]);
  assertEquals(sent.length, 0);
  assertEquals((await openInvites(wsA)).length, 0);
  // Another workspace's quota is its own.
  const other = await call(
    handlerWith(mailer),
    { workspaceId: wsB, invites: [{ email: 'late1@x.com', firstName: 'Late' }] },
    await jwtFor(coachB.email),
  );
  assertEquals((await other.json()).results[0].status, 'sent');
});

t('take_invite_quota is not callable by a coach', async () => {
  const { wsA, jwt } = await setup();
  const asCoach = createClient(URL_, ANON, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  for (const fn of ['take_invite_quota', 'give_back_invite_quota']) {
    const { error } = await asCoach.rpc(fn, { p_workspace_id: wsA, p_email: 'x@x.com' });
    // 42501: no EXECUTE privilege. PGRST202: PostgREST hides functions the role cannot run.
    assert(error && ['42501', 'PGRST202'].includes(error.code), `${fn}: ${error?.code} ${error?.message}`);
  }
});

t('failed sends give their quota back (M1)', async () => {
  const { wsA, jwt } = await setup();
  const req = { workspaceId: wsA, invites: [{ email: 'flaky@x.com', firstName: 'Flaky' }] };
  const down = fakeMailer(['flaky@x.com']);
  // More failures than the per-address allowance: none of them uses it up.
  for (let i = 0; i < 4; i++) {
    const r = (await (await call(handlerWith(down.mailer), req, jwt)).json()).results[0];
    assertEquals(r, { email: 'flaky@x.com', status: 'error', message: "We couldn't send this email. Use Resend to try again." });
  }
  const up = fakeMailer();
  for (let i = 0; i < 3; i++) {
    await backdateInvite(wsA, 3);
    assertEquals((await (await call(handlerWith(up.mailer), req, jwt)).json()).results[0].status, 'resent');
  }
  assertEquals(up.sent.length, 3, 'all 3 of the day\'s emails are still available after the failures');
});

t('inviting your own coach email suggests the +client address', async () => {
  const { coachA, wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const res = await call(
    handlerWith(mailer),
    { workspaceId: wsA, invites: [{ email: coachA.email.toUpperCase(), firstName: 'Me' }] },
    jwt,
  );
  const r = (await res.json()).results[0];
  assertEquals(r.status, 'is_coach');
  assertEquals(r.message, selfInviteMessage(coachA.email));
  assertEquals((await openInvites(wsA)).length, 0);
  assertEquals(sent.length, 0);
});

t('one send failure does not abort the other rows', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer(['bad@x.com']);
  const res = await call(
    handlerWith(mailer),
    {
      workspaceId: wsA,
      invites: [
        { email: 'bad@x.com', firstName: 'Bad' },
        { email: 'good@x.com', firstName: 'Good' },
      ],
    },
    jwt,
  );
  assertEquals(res.status, 200);
  const results = (await res.json()).results;
  assertEquals(
    results.map((r: { status: string }) => r.status),
    ['error', 'sent'],
  );
  assertEquals((await openInvites(wsA)).length, 2);
  assertEquals(sent.length, 1);
});

t('refuses to send when RESEND_API_KEY is set but PUBLIC_SITE_URL is not', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const handler = createHandler({
    mailer,
    supabaseAdmin: admin,
    supabaseUrl: URL_,
    anonKey: ANON,
    publicSiteUrl: undefined,
    usesResend: true,
  });
  const res = await call(
    handler,
    { workspaceId: wsA, invites: [{ email: 'x@x.com', firstName: 'X' }] },
    jwt,
  );
  assertEquals(res.status, 500);
  assertEquals(await res.json(), { error: 'Server misconfigured' });
  assertEquals(sent.length, 0);
  assertEquals((await openInvites(wsA)).length, 0);
});

t('strips trailing slashes from PUBLIC_SITE_URL in the invite link', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const handler = createHandler({
    mailer,
    supabaseAdmin: admin,
    supabaseUrl: URL_,
    anonKey: ANON,
    publicSiteUrl: 'http://site.test//',
  });
  const res = await call(
    handler,
    { workspaceId: wsA, invites: [{ email: 'x@x.com', firstName: 'X' }] },
    jwt,
  );
  assertEquals(res.status, 200);
  const link = /http:\/\/site\.test[^\s"<]*/.exec(sent[0]!.text)?.[0];
  assertEquals(link?.startsWith('http://site.test/invite/'), true);
});

t('paces sends by sendIntervalMs', async () => {
  const { wsA, jwt } = await setup();
  const times: number[] = [];
  const mailer: Mailer = {
    send() {
      times.push(Date.now());
      return Promise.resolve();
    },
  };
  const handler = createHandler({
    mailer,
    supabaseAdmin: admin,
    supabaseUrl: URL_,
    anonKey: ANON,
    publicSiteUrl: 'http://site.test',
    sendIntervalMs: 200,
  });
  await call(
    handler,
    {
      workspaceId: wsA,
      invites: [
        { email: 'p1@x.com', firstName: 'P1' },
        { email: 'p2@x.com', firstName: 'P2' },
        { email: 'p3@x.com', firstName: 'P3' },
      ],
    },
    jwt,
  );
  assertEquals(times.length, 3);
  assertEquals(times[1]! - times[0]! >= 190, true);
  assertEquals(times[2]! - times[1]! >= 190, true);
});

t('a concurrent rotation between read and update sends nothing and rotates the token only once', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const req = { workspaceId: wsA, invites: [{ email: 'race@x.com', firstName: 'Race' }] };
  await call(handlerWith(mailer), req, jwt);
  await backdateInvite(wsA, 3);
  sent.length = 0;

  // Another request rotates the token right after ours has read the row and before our update runs.
  let concurrentHash = '';
  const concurrentRotation = async () => {
    concurrentHash = 'concurrent-' + uid();
    const { error } = await admin
      .from('client_invites')
      .update({ token_hash: concurrentHash, sent_at: new Date().toISOString() })
      .eq('workspace_id', wsA);
    if (error) throw error;
  };
  // The write goes through reserve_invite_seat: the concurrent rotation lands just before it.
  const racing = new Proxy(admin, {
    get(target, prop, receiver) {
      if (prop !== 'rpc') return Reflect.get(target, prop, receiver);
      // deno-lint-ignore no-explicit-any
      return async (fn: string, args?: any) => {
        if (fn === 'reserve_invite_seat') await concurrentRotation();
        return target.rpc(fn, args);
      };
    },
  }) as SupabaseClient;

  const handler = createHandler({
    mailer, supabaseAdmin: racing, supabaseUrl: URL_, anonKey: ANON, publicSiteUrl: 'http://site.test',
  });
  const res = await call(handler, req, jwt);
  const result = (await res.json()).results[0];
  assertEquals(result.status, 'resent');
  assertEquals(result.message, 'Already sent a moment ago. The link in that email still works.');
  assertEquals(sent.length, 0);
  const rows = await openInvites(wsA);
  assertEquals(rows.length, 1);
  assertEquals(rows[0].token_hash, concurrentHash); // our request did not overwrite the concurrent one

  // The lost race gave its quota back: the first send counted once, so 2 more emails are allowed today, then no more.
  const h = handlerWith(mailer);
  for (const expected of ['resent', 'resent', 'error']) {
    await backdateInvite(wsA, 3);
    assertEquals((await (await call(h, req, jwt)).json()).results[0].status, expected);
  }
  assertEquals(sent.length, 2);
});

t('billing enforced: an invite with no seat left is refused in plain words, nothing is written or emailed', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const set = (on: boolean) => admin.from('app_config').update({ billing_enforced: on }).eq('id', true);
  const { error } = await admin.from('workspace_billing').update({ status: 'free' }).eq('workspace_id', wsA);
  if (error) throw error;
  try {
    const first = await call(handlerWith(mailer), {
      workspaceId: wsA,
      invites: [1, 2, 3, 4, 5].map((n) => ({ email: `seat${n}@x.com`, firstName: `S${n}` })),
    }, jwt);
    assertEquals((await first.json()).results.map((r: { status: string }) => r.status), ['sent', 'sent', 'sent', 'sent', 'sent']);
    const enforced = await set(true);
    if (enforced.error) throw enforced.error;
    const res = await call(handlerWith(mailer), { workspaceId: wsA, invites: [{ email: 'seat6@x.com', firstName: 'S6' }] }, jwt);
    assertEquals((await res.json()).results, [{
      email: 'seat6@x.com',
      status: 'client_limit',
      message: 'Your plan allows 5 clients. Upgrade, remove a client or cancel an invite to free a seat.',
    }]);
    assertEquals(sent.length, 5);
    assertEquals((await openInvites(wsA)).length, 5);
  } finally {
    await set(false);
  }
});

// Resend carries the invite's id: a list row or a tab that hasn't refreshed must not invite the old email again.
const CHANGED_MESSAGE = 'This invite was changed or cancelled, so nothing was sent.';
const changed = (email: string) => ({ results: [{ email, status: 'error', message: CHANGED_MESSAGE }] });

/** An invite of workspace A that went out 3 minutes ago (past the cooldown). */
async function sentInvite(ws: string, jwt: string, email: string) {
  const first = await call(handlerWith(fakeMailer().mailer), { workspaceId: ws, invites: [{ email, firstName: 'Ana' }] }, jwt);
  assertEquals((await first.json()).results[0].status, 'sent');
  const { data, error } = await admin.from('client_invites').select('id').eq('workspace_id', ws).eq('email', email).is('accepted_at', null).single();
  if (error) throw error;
  return data.id as string;
}
const resendOf = (ws: string, inviteId: string, email: string) => ({ workspaceId: ws, invites: [{ email, firstName: 'Ana', inviteId }] });

t('resend with the invite\'s own id sends as usual, however the email is written', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const id = await sentInvite(wsA, jwt, 'ana@x.com');
  await backdateInvite(wsA, 3);
  const res = await call(handlerWith(mailer), resendOf(wsA, id, '  Ana@X.com '), jwt);
  assertEquals((await res.json()).results, [{ email: 'ana@x.com', status: 'resent' }]);
  assertEquals(sent.map((m) => m.to), ['ana@x.com']);
  assertEquals((await openInvites(wsA)).map((r) => r.id), [id]);
});

t('resend of an invite that was replaced, moved or cancelled sends nothing, writes nothing and says so', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const h = handlerWith(mailer);
  const id = await sentInvite(wsA, jwt, 'old@x.com');

  // Moved in place (the plan's client limit): the same id, another email.
  const moved = await admin.from('client_invites').update({ email: 'new@x.com' }).eq('id', id);
  if (moved.error) throw moved.error;
  await backdateInvite(wsA, 3);
  const before = await openInvites(wsA);
  assertEquals(await (await call(h, resendOf(wsA, id, 'old@x.com'), jwt)).json(), changed('old@x.com'));
  assertEquals(await openInvites(wsA), before);

  // Cancelled.
  await admin.from('client_invites').delete().eq('id', id);
  assertEquals(await (await call(h, resendOf(wsA, id, 'old@x.com'), jwt)).json(), changed('old@x.com'));
  assertEquals(await openInvites(wsA), []);

  // Replaced by a newer invite for the same email.
  const newer = await sentInvite(wsA, jwt, 'old@x.com');
  await backdateInvite(wsA, 3);
  const kept = await openInvites(wsA);
  assertEquals(await (await call(h, resendOf(wsA, id, 'old@x.com'), jwt)).json(), changed('old@x.com'));
  assertEquals(await openInvites(wsA), kept);
  assertEquals(sent.length, 0);

  // None of them used the address's 3 emails a day: the 2 real ones above leave one more.
  const last = await call(h, resendOf(wsA, newer, 'old@x.com'), jwt);
  assertEquals((await last.json()).results[0].status, 'resent');
  assertEquals(sent.length, 1);
});

t("another workspace's invite id gets the same answer as a cancelled one, and an id that isn't a uuid is a bad request", async () => {
  const { coachB, wsA, wsB, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const h = handlerWith(mailer);
  const theirs = await sentInvite(wsB, await jwtFor(coachB.email), 'theirs@x.com');
  await backdateInvite(wsB, 3);
  const before = await openInvites(wsB);

  const other = await call(h, resendOf(wsA, theirs, 'theirs@x.com'), jwt);
  const unknown = await call(h, resendOf(wsA, crypto.randomUUID(), 'theirs@x.com'), jwt);
  assertEquals([other.status, unknown.status], [200, 200]);
  assertEquals(await other.json(), changed('theirs@x.com'));
  assertEquals(await unknown.json(), changed('theirs@x.com'));

  const bad = await call(h, resendOf(wsA, 'not-an-id', 'theirs@x.com'), jwt);
  assertEquals(bad.status, 400);
  await bad.body?.cancel();
  assertEquals(sent.length, 0);
  assertEquals(await openInvites(wsA), []);
  assertEquals(await openInvites(wsB), before);
});

t('the email changes, or the invite is cancelled, while a resend is under way: nothing is sent or written', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  for (const how of ['moved', 'cancelled'] as const) {
    const email = `${how}@x.com`;
    const id = await sentInvite(wsA, jwt, email);
    await backdateInvite(wsA, 3);
    const racing = new Proxy(admin, {
      get(target, prop, receiver) {
        if (prop !== 'rpc') return Reflect.get(target, prop, receiver);
        // deno-lint-ignore no-explicit-any
        return async (fn: string, args?: any) => {
          if (fn === 'reserve_invite_seat') {
            const row = admin.from('client_invites');
            const { error } = await (how === 'moved' ? row.update({ email: `${how}-new@x.com` }) : row.delete()).eq('id', id);
            if (error) throw error;
          }
          return target.rpc(fn, args);
        };
      },
    }) as SupabaseClient;
    const h = createHandler({ mailer, supabaseAdmin: racing, supabaseUrl: URL_, anonKey: ANON, publicSiteUrl: 'http://site.test' });
    assertEquals(await (await call(h, resendOf(wsA, id, email), jwt)).json(), changed(email));
    assert(!(await openInvites(wsA)).some((r) => r.email === email), how);
  }
  assertEquals(sent.length, 0);
});

t('someone who joined meanwhile is still "already your client", with or without the id', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const person = await makeUser('joined', 'Ana', '');
  const id = await sentInvite(wsA, jwt, person.email);
  await admin.from('client_invites').update({ accepted_at: new Date().toISOString() }).eq('id', id);
  await addClient(wsA, person.id);
  for (const inviteId of [id, undefined]) {
    const res = await call(handlerWith(mailer), { workspaceId: wsA, invites: [{ email: person.email, firstName: 'Ana', inviteId }] }, jwt);
    assertEquals((await res.json()).results, [{ email: person.email, status: 'already_member' }]);
  }
  assertEquals(sent.length, 0);
});

t('without an id (older tabs, the phone app) everything is as before: a cancelled or moved email is invited anew', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const id = await sentInvite(wsA, jwt, 'plain@x.com');
  await admin.from('client_invites').delete().eq('id', id);
  const res = await call(handlerWith(mailer), { workspaceId: wsA, invites: [{ email: 'plain@x.com', firstName: 'Ana' }] }, jwt);
  assertEquals((await res.json()).results, [{ email: 'plain@x.com', status: 'sent' }]);
  assertEquals(sent.map((m) => m.to), ['plain@x.com']);
  assertEquals((await openInvites(wsA)).map((r) => r.email), ['plain@x.com']);
});

t('an expired invite with its id is still sent again, with a new link', async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const id = await sentInvite(wsA, jwt, 'late@x.com');
  // One clock reading: two could differ by a millisecond, which puts the pair past the 14-day window.
  const now = Date.now();
  const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const { error } = await admin.from('client_invites').update({ sent_at: ago(20), expires_at: ago(6) }).eq('id', id);
  if (error) throw error;
  const res = await call(handlerWith(mailer), resendOf(wsA, id, 'late@x.com'), jwt);
  assertEquals((await res.json()).results, [{ email: 'late@x.com', status: 'resent' }]);
  assertEquals(sent.map((m) => m.to), ['late@x.com']);
  const [row] = await openInvites(wsA);
  assertEquals(row.id, id);
  assert(new Date(row.expires_at).getTime() > Date.now());
});

t("the invite changes while a resend is under way and can't be read again: with an id the normal error, without one as before", async () => {
  const { wsA, jwt } = await setup();
  const { mailer, sent } = fakeMailer();
  const answers: unknown[] = [];
  for (const withId of [true, false]) {
    const email = `unread-${withId}@x.com`;
    const id = await sentInvite(wsA, jwt, email);
    await backdateInvite(wsA, 3);
    let lost = false;
    const racing = new Proxy(admin, {
      get(target, prop, receiver) {
        if (prop === 'from' && lost) {
          const down = { select: () => down, eq: () => down, maybeSingle: () => Promise.resolve({ data: null, error: { message: 'down' } }) };
          return () => down;
        }
        if (prop !== 'rpc') return Reflect.get(target, prop, receiver);
        // deno-lint-ignore no-explicit-any
        return async (fn: string, args?: any) => {
          if (fn === 'reserve_invite_seat') {
            const { error } = await admin.from('client_invites').delete().eq('id', id);
            if (error) throw error;
            lost = true;
          }
          return target.rpc(fn, args);
        };
      },
    }) as SupabaseClient;
    const h = createHandler({ mailer, supabaseAdmin: racing, supabaseUrl: URL_, anonKey: ANON, publicSiteUrl: 'http://site.test' });
    const invite = { email, firstName: 'Ana', ...(withId ? { inviteId: id } : {}) };
    answers.push((await (await call(h, { workspaceId: wsA, invites: [invite] }, jwt)).json()).results[0]);
  }
  assertEquals(answers, [
    { email: 'unread-true@x.com', status: 'error', message: 'Something went wrong. Please try again.' },
    { email: 'unread-false@x.com', status: 'resent', message: 'Already sent a moment ago. The link in that email still works.' },
  ]);
  assertEquals(sent.length, 0);
});
