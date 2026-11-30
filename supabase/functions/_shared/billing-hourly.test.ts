// The hourly billing job (private.billing_rebalance_hourly, 20261130410000_billing_rebalance.sql) commits after each
// workspace, which pgTAP can't run (every pgTAP file is one transaction, and COMMIT inside it fails). This test CALLs it
// for real, outside any transaction, with billing enforced, and checks it completes and rebalances. Needs
// SUPABASE_DB_URL (CI and the local test script set it from `supabase status`); skipped without it. It switches
// app_config.billing_enforced on for a moment and always switches it off again.
import { assert, assertEquals } from '@std/assert';
import postgres from 'postgres';

const DB = Deno.env.get('SUPABASE_DB_URL');

Deno.test({
  name: 'billing hourly job: CALL completes with billing enforced and hands a free seat to a paused client',
  ignore: !DB,
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const sql = postgres(DB!, { max: 1, onnotice: () => {} });
    const tag = crypto.randomUUID().slice(0, 8);
    const users: string[] = [];
    let ws: string | null = null;
    try {
      const mkUser = async (label: string) => {
        const [u] = await sql`
          insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
          values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
            ${`${label}-${tag}@hourly.test`}, '', now(), '{"provider":"email","providers":["email"]}',
            ${sql.json({ full_name: label })}, now(), now())
          returning id`;
        users.push(u!.id);
        return u!.id as string;
      };
      const coach = await mkUser('coach');
      const [w] = await sql`insert into public.workspaces (name) values (${'Hourly ' + tag}) returning id`;
      ws = w!.id as string;
      await sql`insert into public.workspace_members (workspace_id, user_id, role) values (${ws}, ${coach}, 'owner')`;
      await sql`update public.workspace_billing set status = 'free' where workspace_id = ${ws}`;
      const clients: string[] = [];
      for (let i = 0; i < 4; i++) {
        const c = await mkUser(`client${i}`);
        clients.push(c);
        await sql`insert into public.workspace_members (workspace_id, user_id, role) values (${ws}, ${c}, 'client')`;
      }

      await sql`update public.app_config set billing_enforced = true`;
      // Four clients on Free (5): a pause written by hand leaves a free seat that only a rebalance hands back.
      await sql`insert into public.paused_clients (workspace_id, user_id) values (${ws}, ${clients[0]!})`;
      await sql`call private.billing_rebalance_hourly()`;
      const [left] = await sql`select count(*)::int as n from public.paused_clients where workspace_id = ${ws}`;
      assertEquals(left!.n, 0, 'the hourly job un-paused the client (a free seat)');

      // Over the limit: the job pauses down to it (and keeps going past this workspace without failing).
      await sql`update public.workspace_billing set client_limit_override = 2 where workspace_id = ${ws}`;
      await sql`delete from public.paused_clients where workspace_id = ${ws}`;
      await sql`call private.billing_rebalance_hourly()`;
      const [paused] = await sql`select count(*)::int as n from public.paused_clients where workspace_id = ${ws}`;
      assertEquals(paused!.n, 2, 'limit 2 with 4 clients: the job pauses 2');

      const [job] = await sql`select command from cron.job where jobname = 'billing-rebalance'`;
      assert(job, 'the job is scheduled');
      assertEquals(job.command, 'call private.billing_rebalance_hourly()');
    } finally {
      await sql`update public.app_config set billing_enforced = false`;
      if (ws) await sql`delete from public.workspaces where id = ${ws}`;
      for (const id of users) await sql`delete from auth.users where id = ${id}`;
      await sql.end();
    }
  },
});
