// "Add coach" fails after the account was made, on the real database: open client invites to that email survive the
// undo, and a workspace whose reply was lost is never undone. index.test.ts covers the rest with mocked clients.
// SUPABASE_DB_URL makes the owner admin (only a database session may write admin_users); skipped without it.
import { assert, assertEquals } from '@std/assert';
import postgres from 'postgres';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHandler, MESSAGES } from './index.ts';

const DB = Deno.env.get('SUPABASE_DB_URL');
const URL_ = Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const uid = () => crypto.randomUUID().slice(0, 8);
const newClient = () => createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

type Ctx = { admin: SupabaseClient; sql: postgres.Sql; ownerId: string; email: string; invites: () => Promise<number> };

function t(name: string, fn: (c: Ctx) => Promise<void>) {
  Deno.test({
    name,
    ignore: !DB,
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
      const sql = postgres(DB!);
      const admin = newClient();
      const email = `new-coach-${uid()}@undo.test`;
      const made = await admin.auth.admin.createUser({ email: `owner-${uid()}@undo.test`, email_confirm: true });
      if (made.error) throw made.error;
      const ownerId = made.data.user.id;
      await sql`insert into public.admin_users (user_id, role) values (${ownerId}, 'owner')`;
      const [ws] = await sql`insert into public.workspaces (name) values ('Undo WS') returning id`;
      await sql`insert into public.client_invites (workspace_id, email, first_name, last_name, token_hash, sent_at, expires_at)
        values (${ws!.id}, ${email}, 'Kay', '', ${'h-' + uid()}, now(), now() + interval '14 days')`;
      const invites = async () => (await sql`select 1 from public.client_invites where email = ${email}`).length;
      try {
        await fn({ admin, sql, ownerId, email, invites });
      } finally {
        await sql`delete from public.workspaces where name in ('Undo WS', 'Undo Coach WS')`;
        await sql`delete from auth.users where id = ${ownerId} or email = ${email}`;
        await sql.end();
      }
    },
  });
}

/** Add coach as the owner. The invited account is real; only its email is not sent. */
function addCoach(c: Ctx, supabaseAdmin: SupabaseClient) {
  supabaseAdmin.auth.admin.inviteUserByEmail = ((email: string) =>
    supabaseAdmin.auth.admin.generateLink({ type: 'invite', email })) as never;
  const caller = {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: c.ownerId } }, error: null }) },
    rpc: () => Promise.resolve({ data: true, error: null }),
  } as unknown as SupabaseClient;
  const handler = createHandler({
    supabaseAdmin,
    createCallerClient: () => caller,
    mailer: { send: () => Promise.resolve() },
    publicSiteUrl: 'https://sovafit.app',
    passkeysEnabled: () => Promise.resolve(false),
  });
  const body = { action: 'create', email: c.email, firstName: 'Kay', lastName: 'Rivera', workspaceName: 'Undo Coach WS' };
  return handler(new Request('http://x', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify(body) }));
}

/** admin_create_coach refused by the database (a blank name), or run and committed with its reply lost. */
function createFails(how: 'refused' | 'reply lost') {
  const client = newClient();
  const real = client.rpc.bind(client);
  client.rpc = ((fn: string, args: Record<string, unknown>) => {
    if (fn !== 'admin_create_coach') return real(fn, args);
    if (how === 'refused') return real(fn, { ...args, p_workspace_name: '' });
    return (async () => {
      await real(fn, args);
      return { data: null, error: { message: 'TypeError: fetch failed' } };
    })();
  }) as unknown as typeof client.rpc;
  return client;
}
const accounts = (c: Ctx) => c.sql`select id from auth.users where email = ${c.email}`;

t('add coach fails: the account goes, client invites to that email stay, and adding again works', async (c) => {
  assertEquals((await addCoach(c, createFails('refused'))).status, 500);
  assertEquals((await accounts(c)).length, 0);
  assertEquals(await c.invites(), 1, 'the client invite is still there');
  const again = await addCoach(c, newClient());
  assertEquals(again.status, 200, await again.clone().text());
});

t('add coach went through but its reply was lost: success, the coach and workspace stay', async (c) => {
  const res = await addCoach(c, createFails('reply lost'));
  assertEquals(res.status, 200);
  const [row] = await c.sql`select m.workspace_id, m.user_id from public.workspace_members m
    join auth.users u on u.id = m.user_id where u.email = ${c.email} and m.role = 'owner'`;
  assert(row, 'the coach still owns the workspace');
  assertEquals(await res.json(), { created: true, userId: row.user_id, workspaceId: row.workspace_id });
});

t('add coach fails and the account cannot be undone safely: it stays, the invite stays, the admin is told', async (c) => {
  const client = createFails('refused');
  client.auth.admin.updateUserById = () =>
    Promise.resolve({ data: { user: null }, error: Object.assign(new Error('down'), { status: 500 }) }) as never;
  const res = await addCoach(c, client);
  assertEquals(res.status, 500);
  assertEquals(await res.json(), { error: 'retry', message: (MESSAGES as Record<string, string>).notUndone });
  assertEquals((await accounts(c)).length, 1);
  assertEquals(await c.invites(), 1);
});
