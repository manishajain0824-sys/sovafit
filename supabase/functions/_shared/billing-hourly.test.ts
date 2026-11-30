// The hourly billing job (private.billing_rebalance_hourly, 20261130410000_billing_rebalance.sql) commits after each
// workspace, which pgTAP can't run (every pgTAP file is one transaction, and COMMIT inside it fails). This test CALLs it
// for real, outside any transaction, with billing enforced, and checks it completes and rebalances. Needs
// SUPABASE_DB_URL (CI and the local test script set it from `supabase status`); skipped without it.
// Switching enforcement on touches every workspace in the database (the one-time rebalance, trial end dates), so the
// test snapshots app_config, workspace_billing and paused_clients first and puts them back exactly in `finally`.
// Deno runs test files one after another (no --parallel in CI or the local script), so no other database test runs
// while enforcement is on.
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
    // One connection (max: 1), so these temp tables live for the whole test.
    await sql`create temp table snap_app_config as select * from public.app_config`;
    await sql`create temp table snap_billing as select * from public.workspace_billing`;
    await sql`create temp table snap_paused as select * from public.paused_clients`;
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
      // Switches first (off again: every later write below is then a no-op for billing), then the billing rows, then
      // the pause rows, exactly as they were.
      await sql`update public.app_config c set billing_enforced = s.billing_enforced, billing_enabled = s.billing_enabled,
                  billing_lock_min_build = s.billing_lock_min_build, ios_min_build = s.ios_min_build
                from snap_app_config s where c.id = s.id`;
      if (ws) await sql`delete from public.workspaces where id = ${ws}`;
      for (const id of users) await sql`delete from auth.users where id = ${id}`;
      await sql`update public.workspace_billing b set status = s.status, tier_code = s.tier_code, interval = s.interval,
                  price_book = s.price_book, market = s.market, client_limit_override = s.client_limit_override,
                  trial_ends_at = s.trial_ends_at, current_period_end = s.current_period_end,
                  active_choice_at = s.active_choice_at, updated_at = s.updated_at
                from snap_billing s where b.workspace_id = s.workspace_id`;
      await sql`delete from public.paused_clients p
                where not exists (select 1 from snap_paused s where s.workspace_id = p.workspace_id and s.user_id = p.user_id)`;
      await sql`insert into public.paused_clients select s.* from snap_paused s
                where exists (select 1 from public.workspace_members m
                              where m.workspace_id = s.workspace_id and m.user_id = s.user_id and m.role = 'client')
                on conflict (workspace_id, user_id) do update set paused_at = excluded.paused_at`;
      const [after] = await sql`select (select billing_enforced from public.app_config) as enforced,
                                 (select count(*)::int from public.paused_clients) as paused,
                                 (select count(*)::int from snap_paused) as before`;
      assertEquals(after!.enforced, false);
      assertEquals(after!.paused, after!.before, 'the pause rows are back as they were');
      await sql.end();
    }
  },
});
