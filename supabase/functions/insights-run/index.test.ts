import { assertEquals } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHandler } from './index.ts';

// Mocked client: the database half (who may call what, dedupe, drafts never sent) is proven by
// supabase/tests/i1_insights.test.sql.

type Call = { name: string; args: Record<string, unknown> };
const WS = '11111111-1111-4111-8111-111111111111';
const C1 = '22222222-2222-4222-8222-222222222222';

function fakeAdmin(calls: Call[], opts: { clients?: unknown[]; fail?: string } = {}) {
  const clients = opts.clients ?? [
    { client_id: C1, first_name: 'Ana', zone: 'Europe/London', today: '2026-12-17', joined: '2026-01-01', rules: { new_scan: {}, checkin_draft: {} } },
  ];
  return {
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === opts.fail) return Promise.resolve({ data: null, error: { message: 'boom' } });
      if (name === 'insights_clients') return Promise.resolve({ data: { workspace_id: WS, zone: 'Europe/London', coach_today: '2026-12-20', clients }, error: null });
      if (name === 'insights_inputs') {
        return Promise.resolve({
          data: [{ client_id: C1, scheduled: [], logs: [], meals: [], first_meal: null, target: null, week_plans: [], goal: null, weights: [], sleep: [], last_scan: '2026-12-16', prs: [], open_insights: 0 }],
          error: null,
        });
      }
      return Promise.resolve({ data: { inserted: 1 }, error: null });
    },
  } as unknown as SupabaseClient;
}

const post = (body: unknown, secret: string | null = 's3cret') =>
  new Request('http://x/insights-run', { method: 'POST', headers: secret ? { 'x-insights-secret': secret } : {}, body: JSON.stringify(body) });

Deno.test('refuses without the right secret, or with none configured', async () => {
  const calls: Call[] = [];
  const h = createHandler({ supabaseAdmin: fakeAdmin(calls), cronSecret: 's3cret' });
  assertEquals((await h(post({ job: 'nightly', workspace_id: WS }, null))).status, 401);
  assertEquals((await h(post({ job: 'nightly', workspace_id: WS }, 'wrong'))).status, 401);
  const open = createHandler({ supabaseAdmin: fakeAdmin(calls), cronSecret: '' });
  assertEquals((await open(post({ job: 'nightly', workspace_id: WS }, ''))).status, 401);
  assertEquals((await h(new Request('http://x', { method: 'GET' }))).status, 405);
  assertEquals(calls.length, 0);
});

Deno.test('refuses a bad body', async () => {
  const calls: Call[] = [];
  const h = createHandler({ supabaseAdmin: fakeAdmin(calls), cronSecret: 's3cret' });
  assertEquals((await h(post({ job: 'send', workspace_id: WS }))).status, 400);
  assertEquals((await h(post({ job: 'nightly', workspace_id: 'x; drop' }))).status, 400);
  assertEquals((await h(new Request('http://x', { method: 'POST', headers: { 'x-insights-secret': 's3cret' }, body: '{' }))).status, 400);
  assertEquals(calls.length, 0);
});

Deno.test('nightly: reads, evaluates, writes only through upsert_client_insights', async () => {
  const calls: Call[] = [];
  const res = await createHandler({ supabaseAdmin: fakeAdmin(calls), cronSecret: 's3cret' })(post({ job: 'nightly', workspace_id: WS }));
  assertEquals(res.status, 200);
  assertEquals(calls.map((c) => c.name), ['insights_clients', 'insights_inputs', 'upsert_client_insights']);
  assertEquals(calls[1]?.args, { p_workspace_id: WS, p_client_ids: [C1], p_from: '2026-10-15', p_to: '2026-12-17' });
  const items = calls[2]?.args.p_items as { rule_key: string; period_key: string }[];
  assertEquals(items.map((i) => [i.rule_key, i.period_key]), [['new_scan', 'scan:2026-12-16']]);
});

Deno.test('draft: saves through save_weekly_drafts and nothing else (never sends)', async () => {
  const calls: Call[] = [];
  const res = await createHandler({ supabaseAdmin: fakeAdmin(calls), cronSecret: 's3cret' })(post({ job: 'draft', workspace_id: WS }));
  assertEquals(res.status, 200);
  assertEquals(calls.map((c) => c.name), ['insights_clients', 'insights_inputs', 'save_weekly_drafts']);
  assertEquals([calls[1]?.args.p_from, calls[1]?.args.p_to], ['2026-11-30', '2026-12-20']);
  const items = calls[2]?.args.p_items as { week_start: string; message: string }[];
  assertEquals(items[0]?.week_start, '2026-12-14');
});

Deno.test('no clients with rules on: no further calls', async () => {
  const calls: Call[] = [];
  const res = await createHandler({ supabaseAdmin: fakeAdmin(calls, { clients: [] }), cronSecret: 's3cret' })(post({ job: 'nightly', workspace_id: WS }));
  assertEquals(await res.json(), { clients: 0, items: 0, result: null });
  assertEquals(calls.map((c) => c.name), ['insights_clients']);
});

Deno.test('a database error answers 500 for a retry', async () => {
  const calls: Call[] = [];
  const res = await createHandler({ supabaseAdmin: fakeAdmin(calls, { fail: 'insights_inputs' }), cronSecret: 's3cret' })(post({ job: 'nightly', workspace_id: WS }));
  assertEquals(res.status, 500);
});
