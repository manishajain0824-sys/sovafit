import { assertEquals } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHandler } from './index.ts';
import type { RazorpayApi } from '../_shared/razorpay.ts';

const WS = '11111111-1111-4111-8111-111111111111';
type RpcResult = { data?: unknown; error?: { code?: string; message: string } | null };

function setup(o: { user?: boolean; coach?: boolean; coachError?: boolean; plan?: Record<string, unknown>; prepare?: RpcResult; record?: RpcResult; reuse?: { id: string; status: string; plan_id: string } | null; createFails?: boolean; noApi?: boolean } = {}) {
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  const created: Record<string, unknown>[] = [];
  const admin = {
    rpc(name: string, args: Record<string, unknown>) {
      rpcCalls.push({ name, args });
      const r = name === 'billing_checkout_prepare'
        ? o.prepare ?? { data: { plan_id: 'plan_solo_m', amount_minor: 149900, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: null } }
        : o.record ?? { data: 'attempt-1' };
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
    },
  } as unknown as SupabaseClient;
  const caller = {
    auth: { getUser: () => Promise.resolve(o.user === false ? { data: { user: null }, error: { message: 'bad' } } : { data: { user: { id: 'user-1' } }, error: null }) },
    rpc: () => Promise.resolve(o.coachError ? { data: null, error: { code: 'XX000', message: 'x' } } : { data: o.coach ?? true, error: null }),
  } as unknown as SupabaseClient;
  const api = {
    getSubscription: (id: string) => Promise.resolve(o.reuse ?? { id, status: 'created', plan_id: 'plan_solo_m' }),
    getPlan: (id: string) => {
      const d = (o.prepare?.data ?? { amount_minor: 149900, currency: 'INR' }) as { amount_minor: number; currency: string };
      return Promise.resolve(o.plan ?? { id, period: id.endsWith('_y') ? 'yearly' : 'monthly', interval: 1, item: { amount: d.amount_minor, currency: d.currency } });
    },
    createSubscription(input: Record<string, unknown>) {
      if (o.createFails) return Promise.reject(new Error('razorpay subscriptions call failed (400)'));
      created.push(input);
      return Promise.resolve({ id: 'sub_new' });
    },
  } as unknown as RazorpayApi;
  const handler = createHandler({ supabaseAdmin: admin, createCallerClient: () => caller, api: o.noApi ? null : api, keyId: 'rzp_test_pub', keyProblem: o.noApi ? 'a live key is refused outside production' : null });
  const call = (body: unknown, headers: Record<string, string> = { Authorization: 'Bearer jwt' }) =>
    handler(new Request('https://x.test/', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }));
  return { call, rpcCalls, created, handler };
}
const good = { workspaceId: WS, tier: 'solo', interval: 'monthly' };

Deno.test('creates the subscription from the database plan and records it; browser values are ignored', async () => {
  const t = setup();
  const res = await t.call({ ...good, plan_id: 'plan_evil', amount: 1, currency: 'USD', start_at: 1 });
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { subscriptionId: 'sub_new', keyId: 'rzp_test_pub' });
  assertEquals(t.created[0]!.plan_id, 'plan_solo_m');
  assertEquals(t.created[0]!.total_count, 120);
  assertEquals('start_at' in t.created[0]!, false);
  // Razorpay's own default is 30 years: a checkout nobody finishes must end by itself.
  const left = (t.created[0]!.expire_by as number) - Date.now() / 1000;
  assertEquals(left > 47.9 * 3600 && left <= 48 * 3600, true);
  assertEquals(t.rpcCalls.map((c) => c.name), ['billing_checkout_prepare', 'billing_checkout_record']);
  assertEquals(t.rpcCalls[0]!.args.p_user, 'user-1');
});

Deno.test('a Solo checkout in a trial starts at the trial end; yearly is 10 cycles', async () => {
  const t = setup({ prepare: { data: { plan_id: 'plan_solo_y', amount_minor: 1, currency: 'INR', market: 'inr', start_at: '2026-12-30T00:00:00Z', reuse_subscription_id: null } } });
  await t.call({ ...good, interval: 'yearly' });
  assertEquals(t.created[0]!.start_at, Math.floor(Date.parse('2026-12-30T00:00:00Z') / 1000));
  assertEquals(t.created[0]!.total_count, 10);
  assertEquals('expire_by' in t.created[0]!, false); // it already ends at start_at when nobody approves it
});

Deno.test('reuses an unpaid subscription of the same plan instead of creating another', async () => {
  const t = setup({ prepare: { data: { plan_id: 'plan_solo_m', amount_minor: 1, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: 'sub_old' } } });
  const res = await t.call(good);
  assertEquals((await res.json()).subscriptionId, 'sub_old');
  assertEquals(t.created.length, 0);
});

Deno.test('auth: no header, bad JWT, not a coach, not the owner are refused before Razorpay', async () => {
  assertEquals((await setup().call(good, {})).status, 401);
  assertEquals((await setup({ user: false }).call(good)).status, 401);
  let t = setup({ coach: false });
  assertEquals((await t.call(good)).status, 403);
  assertEquals(t.rpcCalls.length, 0);
  t = setup({ prepare: { error: { code: '42501', message: 'only the workspace owner can choose a subscription' } } });
  assertEquals((await t.call(good)).status, 403);
  assertEquals(t.created.length, 0);
});

Deno.test('refusals from the database come back as 409 with the reason', async () => {
  for (const reason of ['billing_disabled', 'usd_checkout_off', 'already_subscribed', 'plan_not_configured', 'comped', 'subscription_pending']) {
    const t = setup({ prepare: { error: { code: '55000', message: reason } } });
    const res = await t.call(good);
    assertEquals([res.status, (await res.json()).error], [409, reason]);
    assertEquals(t.created.length, 0);
  }
});

Deno.test('bad input: free tier, unknown interval, bad workspace id, bad JSON', async () => {
  const t = setup();
  assertEquals((await t.call({ ...good, tier: 'free' })).status, 400);
  assertEquals((await t.call({ ...good, interval: 'weekly' })).status, 400);
  assertEquals((await t.call({ ...good, workspaceId: 'x' })).status, 400);
  assertEquals((await t.call('nope')).status, 400);
  assertEquals((await t.handler(new Request('https://x.test/', { method: 'GET' }))).status, 405);
});

Deno.test('key-mode refusal and Razorpay failure never grant anything and answer retry', async () => {
  assertEquals((await setup({ noApi: true }).call(good)).status, 500);
  const t = setup({ createFails: true });
  assertEquals((await t.call(good)).status, 502);
  assertEquals(t.rpcCalls.map((c) => c.name), ['billing_checkout_prepare']);
});

Deno.test('a record failure is a retry, not a handed-out subscription', async () => {
  const res = await setup({ record: { error: { code: 'XX000', message: 'boom' } } }).call(good);
  assertEquals(res.status, 500);
});

Deno.test('the database gets the enum values month / year, not monthly / yearly', async () => {
  let t = setup();
  await t.call(good);
  assertEquals([t.rpcCalls[0]!.args.p_interval, t.rpcCalls[1]!.args.p_interval], ['month', 'month']);
  t = setup({ prepare: { data: { plan_id: 'plan_solo_y', amount_minor: 149900, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: null } } });
  await t.call({ ...good, interval: 'yearly' });
  assertEquals([t.rpcCalls[0]!.args.p_interval, t.rpcCalls[1]!.args.p_interval], ['year', 'year']);
});

Deno.test('Razorpay plan with another amount, currency or period than the catalog: 409, nothing created', async () => {
  for (const item of [{ amount: 100, currency: 'INR' }, { amount: 149900, currency: 'USD' }]) {
    const t = setup({ plan: { id: 'plan_solo_m', period: 'monthly', interval: 1, item } });
    const res = await t.call(good);
    assertEquals([res.status, (await res.json()).error], [409, 'plan_not_configured']);
    assertEquals(t.created.length, 0);
  }
  const t = setup({ plan: { id: 'plan_solo_m', period: 'yearly', interval: 1, item: { amount: 149900, currency: 'INR' } } });
  assertEquals((await t.call(good)).status, 409);
});

Deno.test('a stored subscription that is no longer unpaid is not reused: a new one is created', async () => {
  const t = setup({
    prepare: { data: { plan_id: 'plan_solo_m', amount_minor: 149900, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: 'sub_old' } },
    reuse: { id: 'sub_old', status: 'authenticated', plan_id: 'plan_solo_m' },
  });
  assertEquals((await (await t.call(good)).json()).subscriptionId, 'sub_new');
});

Deno.test('too many attempts (database) is 409; a failing coach check is 403', async () => {
  const res = await setup({ prepare: { error: { code: '55000', message: 'too_many_attempts' } } }).call(good);
  assertEquals([res.status, (await res.json()).error], [409, 'too_many_attempts']);
  assertEquals((await setup({ coachError: true }).call(good)).status, 403);
});

Deno.test('an earlier subscription is already paid at Razorpay (webhook not here yet): 409 subscription_pending, nothing created', async () => {
  const t = setup({
    prepare: { data: { plan_id: 'plan_solo_m', amount_minor: 149900, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: null, recent_subscription_ids: ['sub_paid'] } },
    reuse: { id: 'sub_paid', status: 'authenticated', plan_id: 'plan_solo_m' },
  });
  const res = await t.call(good);
  assertEquals([res.status, (await res.json()).error], [409, 'subscription_pending']);
  assertEquals(t.created.length, 0);
});

Deno.test('an earlier subscription that was cancelled or expired does not block a new checkout', async () => {
  for (const status of ['cancelled', 'expired', 'completed']) {
    const t = setup({
      prepare: { data: { plan_id: 'plan_solo_m', amount_minor: 149900, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: null, recent_subscription_ids: ['sub_old'] } },
      reuse: { id: 'sub_old', status, plan_id: 'plan_solo_m' },
    });
    const res = await t.call(good);
    assertEquals([status, res.status], [status, 200]);
    assertEquals(t.created.length, 1);
  }
});
