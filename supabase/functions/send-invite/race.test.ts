// "Resend while the client accepts" (billing step 4, must-do 10) with two real database sessions at the same time:
// one accepts the invite inside an open transaction (holding the invite row), the other resends with send-invite's
// compare-and-swap through reserve_invite_seat and has to wait. Needs SUPABASE_DB_URL (CI and the local test script
// set it from `supabase status`); skipped without it.
import { assert, assertEquals } from '@std/assert';
import postgres from 'postgres';
import { createClient } from '@supabase/supabase-js';

const DB = Deno.env.get('SUPABASE_DB_URL');
const URL_ = Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const uid = () => crypto.randomUUID().slice(0, 8);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// sent_at is whole milliseconds: a JavaScript Date (what the driver hands back) can't hold microseconds, and the
// compare-and-swap compares it exactly.
async function fixture(sql: postgres.Sql) {
  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
  const mk = async (label: string) => {
    const email = `${label}-${uid()}@race.test`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: 'race-password-123', email_confirm: true });
    if (error) throw error;
    return { id: data.user.id, email };
  };
  const coach = await mk('coach');
  const client = await mk('client');
  const [ws] = await sql`insert into public.workspaces (name) values ('Race WS') returning id`;
  await sql`insert into public.workspace_members (workspace_id, user_id, role) values (${ws!.id}, ${coach.id}, 'owner')`;
  const [inv] = await sql`
    insert into public.client_invites (workspace_id, email, first_name, last_name, token_hash, sent_at, expires_at, created_by)
    values (${ws!.id}, ${client.email}, 'Race', '', ${'h-' + uid()}, date_trunc('milliseconds', now()) - interval '1 hour',
      now() + interval '13 days', ${coach.id})
    returning id, sent_at`;
  const cleanup = async () => {
    await sql`delete from public.workspaces where id = ${ws!.id}`;
    await admin.auth.admin.deleteUser(client.id);
    await admin.auth.admin.deleteUser(coach.id);
  };
  return { ws: ws!.id as string, client, inv: inv!.id as string, sentAt: inv!.sent_at as Date, cleanup };
}

const resend = (sql: postgres.Sql, ws: string, email: string, sentAt: Date) =>
  sql`select public.reserve_invite_seat(${ws}::uuid, ${email}, ${'h-' + uid()}, now() + interval '14 days',
        null, null, null, true, ${sentAt}::timestamptz) as id`;

Deno.test({
  name: 'resend while the client accepts: the resend waits, then writes nothing (no invite re-opened)',
  ignore: !DB,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const a = postgres(DB!, { max: 1, onnotice: () => {} });
    const b = postgres(DB!, { max: 1, onnotice: () => {} });
    const f = await fixture(a);
    try {
      let resendDone = false;
      let pending: Promise<postgres.RowList<postgres.Row[]>> | null = null;
      await a.begin(async (tx) => {
        const [r] = await tx`select public.accept_invite_for(${f.inv}::uuid, ${f.client.id}::uuid) as result`;
        assertEquals(r!.result, 'ok');
        // The accept holds the invite row until commit: the resend must wait for it.
        pending = resend(b, f.ws, f.client.email, f.sentAt);
        void pending.then(() => (resendDone = true));
        await sleep(400);
        assert(!resendDone, 'the resend waited for the accept to commit');
      });
      const [row] = await pending!;
      assertEquals(row!.id, null, 'nothing written after the accept');
      const open = await a`select count(*)::int as n from public.client_invites where workspace_id = ${f.ws} and accepted_at is null`;
      assertEquals(open[0]!.n, 0);
      const member = await a`select count(*)::int as n from public.workspace_members where workspace_id = ${f.ws} and user_id = ${f.client.id} and role = 'client'`;
      assertEquals(member[0]!.n, 1);
    } finally {
      await f.cleanup();
      await a.end();
      await b.end();
    }
  },
});

Deno.test({
  name: 'accept while a resend is writing: the accept waits, then accepts the same invite',
  ignore: !DB,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const a = postgres(DB!, { max: 1, onnotice: () => {} });
    const b = postgres(DB!, { max: 1, onnotice: () => {} });
    const f = await fixture(a);
    try {
      let acceptDone = false;
      let pending: Promise<postgres.RowList<postgres.Row[]>> | null = null;
      await b.begin(async (tx) => {
        const [r] = await resend(tx, f.ws, f.client.email, f.sentAt);
        assertEquals(r!.id, f.inv, 'the resend rotated the invite');
        pending = a`select public.accept_invite_for(${f.inv}::uuid, ${f.client.id}::uuid) as result`;
        void pending.then(() => (acceptDone = true));
        await sleep(400);
        assert(!acceptDone, 'the accept waited for the resend to commit');
      });
      const [row] = await pending!;
      assertEquals(row!.result, 'ok', 'accepting an invite is never blocked');
    } finally {
      await f.cleanup();
      await a.end();
      await b.end();
    }
  },
});
