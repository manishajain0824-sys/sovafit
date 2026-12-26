import { assertEquals } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHandler } from './index.ts';
import type { RazorpayApi, RzpSubscription } from '../_shared/razorpay.ts';

const WS = '11111111-1111-4111-8111-111111111111';
type RpcResult = { data?: unknown; error?: { code?: string; message: string } | null };

function setup(o: { user?: boolean; coach?: boolean; coachError?: boolean; plan?: Record<string, unknown>; prepare?: RpcResult; record?: RpcResult; reuse?: { id: string; status: string; plan_id: string; start_at?: number | null } | null; createFails?: boolean; noApi?: boolean; subs?: Record<string, string>; cancelFails?: boolean; cancelIgnored?: boolean; notSaved?: boolean; planOf?: string; planFails?: boolean } = {}) {
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  const created: Record<string, unknown>[] = [];
  const cancelled: string[] = [];
  const events: string[][] = [];
  const order: string[] = [];
  const plans: string[][] = [];
  const status: Record<string, string> = { ...o.subs };
  const admin = {
    rpc(name: string, args: Record<string, unknown>) {
      rpcCalls.push({ name, args });
      const r = name === 'billing_checkout_prepare'
        ? o.prepare ?? { data: { plan_id: 'plan_solo_m', amount_minor: 149900, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: null } }
        : o.record ?? { data: 'attempt-1' };
      // The database always names the newest words.
      const data = name === 'billing_checkout_prepare' && r.data ? { consent_version: 'words-2', ...r.data } : r.data;
      return Promise.resolve({ data: data ?? null, error: r.error ?? null });
    },
  } as unknown as SupabaseClient;
  const caller = {
    auth: { getUser: () => Promise.resolve(o.user === false ? { data: { user: null }, error: { message: 'bad' } } : { data: { user: { id: 'user-1' } }, error: null }) },
    rpc: () => Promise.resolve(o.coachError ? { data: null, error: { code: 'XX000', message: 'x' } } : { data: o.coach ?? true, error: null }),
  } as unknown as SupabaseClient;
  const api = {
    cancelSubscriptionNow(id: string) {
      cancelled.push(id);
      order.push(`cancel ${id}`);
      if (o.cancelFails) return Promise.reject(new Error('razorpay subscriptions call failed (400)'));
      if (!o.cancelIgnored) status[id] = 'cancelled';
      return Promise.resolve();
    },
    getSubscription: (id: string): Promise<RzpSubscription> => Promise.resolve(status[id] ? { id, status: status[id], plan_id: 'plan_solo_m' } : o.reuse ?? { id, status: 'created', plan_id: 'plan_solo_m' }),
    getPlan: (id: string) => {
      const d = (o.prepare?.data ?? { amount_minor: 149900, currency: 'INR' }) as { amount_minor: number; currency: string };
      return Promise.resolve(o.plan ?? { id, period: id.endsWith('_y') ? 'yearly' : 'monthly', interval: 1, item: { amount: d.amount_minor, currency: d.currency } });
    },
    createSubscription(input: Record<string, unknown>) {
      if (o.createFails) return Promise.reject(new Error('razorpay subscriptions call failed (400)'));
      created.push(input);
      order.push('create');
      return Promise.resolve({ id: 'sub_new', ...(o.planOf ? { plan_id: o.planOf } : {}) });
    },
  } as unknown as RazorpayApi;
  const handler = createHandler({ supabaseAdmin: admin, createCallerClient: () => caller, api: o.noApi ? null : api, keyId: 'rzp_test_pub', sleep: () => Promise.resolve(),
    store: { storeEvent: ({ id, type }) => (events.push([id, type]), Promise.resolve('new' as const)), markFailed: () => Promise.resolve() },
    process: (id) => (order.push(`saved ${id}`), o.notSaved ? Promise.reject(new Error('db down')) : Promise.resolve()),
    savePlan: (sub, plan) => (plans.push([sub, plan]), o.planFails ? Promise.reject(new Error('db down')) : Promise.resolve()),
    savedEnd: () => Promise.resolve(!o.notSaved), keyProblem: o.noApi ? 'a live key is refused outside production' : null });
  // A coach who ticked the newest words at the price in the catalog, unless the test sends its own consent.
  const price = (o.prepare?.data ?? { amount_minor: 149900, currency: 'INR' }) as { amount_minor: number; currency: string; start_at?: string | null };
  const consent = { version: 'words-2', amountMinor: price.amount_minor, currency: price.currency, firstPaymentAt: price.start_at ?? null };
  const call = (body: unknown, headers: Record<string, string> = { Authorization: 'Bearer jwt' }) =>
    handler(new Request('https://x.test/', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify({ consent, ...(body as object) }) }));
  return { call, rpcCalls, created, handler, cancelled, events, order, plans };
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
  const t = setup({ prepare: { data: { plan_id: 'plan_solo_m', amount_minor: 1, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: 'sub_old', unapproved_subscription_ids: ['sub_old'] } } });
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
    prepare: { data: { plan_id: 'plan_solo_m', amount_minor: 149900, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: 'sub_old', unapproved_subscription_ids: ['sub_old'] } },
    reuse: { id: 'sub_old', status: 'expired', plan_id: 'plan_solo_m' },
  });
  assertEquals((await (await t.call(good)).json()).subscriptionId, 'sub_new');
  assertEquals([t.cancelled, t.events], [[], [['checkout_end_sub_old', 'subscription.cancelled']]]); // its end is saved first
});

Deno.test('too many attempts (database) is 409; a failing coach check is 403', async () => {
  const res = await setup({ prepare: { error: { code: '55000', message: 'too_many_attempts' } } }).call(good);
  assertEquals([res.status, (await res.json()).error], [409, 'too_many_attempts']);
  assertEquals((await setup({ coachError: true }).call(good)).status, 403);
});

Deno.test('an earlier subscription is already paid at Razorpay (webhook not here yet): 409 subscription_pending, nothing created', async () => {
  const t = setup({
    prepare: { data: { plan_id: 'plan_solo_m', amount_minor: 149900, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: null, unapproved_subscription_ids: ['sub_paid'] } },
    reuse: { id: 'sub_paid', status: 'authenticated', plan_id: 'plan_solo_m' },
  });
  const res = await t.call(good);
  assertEquals([res.status, (await res.json()).error], [409, 'subscription_pending']);
  assertEquals(t.created.length, 0);
});

Deno.test('an earlier subscription that was cancelled or expired does not block a new checkout', async () => {
  for (const status of ['cancelled', 'expired', 'completed']) {
    const t = setup({
      prepare: { data: { plan_id: 'plan_solo_m', amount_minor: 149900, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: null, unapproved_subscription_ids: ['sub_old'] } },
      reuse: { id: 'sub_old', status, plan_id: 'plan_solo_m' },
    });
    const res = await t.call(good);
    assertEquals([status, res.status], [status, 200]);
    assertEquals(t.created.length, 1);
  }
});

const prepared = (reuse: string | null, unapproved: string[]) => ({
  data: { plan_id: 'plan_solo_m', amount_minor: 149900, currency: 'INR', market: 'inr', start_at: null, reuse_subscription_id: reuse, unapproved_subscription_ids: unapproved },
});

Deno.test('another plan, or a try too old to reuse: the unapproved one is ended and saved before the new one is created', async () => {
  const t = setup({ prepare: prepared(null, ['sub_old']), subs: { sub_old: 'created' } });
  assertEquals((await (await t.call(good)).json()).subscriptionId, 'sub_new');
  assertEquals(t.order, ['cancel sub_old', 'saved checkout_end_sub_old', 'create']);
  assertEquals(t.events, [['checkout_end_sub_old', 'subscription.cancelled']]);
});

Deno.test('same plan reused: only the other unapproved ones are ended', async () => {
  const t = setup({ prepare: prepared('sub_same', ['sub_same', 'sub_old']), subs: { sub_same: 'created', sub_old: 'created' } });
  assertEquals((await (await t.call(good)).json()).subscriptionId, 'sub_same');
  assertEquals([t.cancelled, t.created.length], [['sub_old'], 0]);
});

Deno.test('the unapproved one cannot be proven ended, or its end cannot be saved: refused, nothing created', async () => {
  for (const fail of [{ cancelFails: true }, { cancelIgnored: true }, { notSaved: true }]) {
    const t = setup({ prepare: prepared(null, ['sub_old']), subs: { sub_old: 'created' }, ...fail });
    const res = await t.call(good);
    assertEquals([res.status, (await res.json()).error], [409, 'old_checkout_not_ended']);
    assertEquals(t.created.length, 0);
  }
});

Deno.test('the cancel call fails but Razorpay did end it: that counts', async () => {
  const t = setup({ prepare: prepared(null, ['sub_old']), subs: { sub_old: 'expired' }, cancelFails: true });
  assertEquals([(await t.call(good)).status, t.cancelled], [200, []]);
});

Deno.test('ever approved at Razorpay: never ended here, and neither is any other', async () => {
  for (const [status, reason] of [['authenticated', 'subscription_pending'], ['active', 'subscription_pending'], ['pending', 'subscription_pending'],
    ['a_new_status', 'subscription_pending'], ['halted', 'old_plan_not_ended'], ['paused', 'old_plan_not_ended']] as const) {
    const t = setup({ prepare: prepared(null, ['sub_try', 'sub_paid']), subs: { sub_try: 'created', sub_paid: status } });
    const res = await t.call(good);
    assertEquals([status, res.status, (await res.json()).error], [status, 409, reason]);
    assertEquals([t.cancelled, t.created.length, t.events.length], [[], 0, 0]);
  }
});

Deno.test('another checkout was recorded meanwhile: 409, and the new subscription is ended, not handed out', async () => {
  for (const [message, status, error] of [['old_checkout_not_ended', 409, 'old_checkout_not_ended'], ['old_plan_not_ended', 409, 'old_plan_not_ended'], ['boom', 500, 'retry']] as const) {
    const t = setup({ record: { error: { code: '55000', message } } });
    const res = await t.call(good);
    assertEquals([res.status, await res.json()], [status, { error }]);
    assertEquals(t.cancelled, ['sub_new']);
  }
});

Deno.test('an old plan that may still charge (database): 409 with its own reason, Razorpay is not asked', async () => {
  const t = setup({ prepare: { error: { code: '55000', message: 'old_plan_not_ended' } } });
  const res = await t.call(good);
  assertEquals([res.status, (await res.json()).error], [409, 'old_plan_not_ended']);
  assertEquals([t.created.length, t.cancelled.length], [0, 0]);
});

Deno.test('the agreement is saved with the checkout: the words, the price and the signed-in person', async () => {
  const t = setup();
  assertEquals((await t.call(good)).status, 200);
  assertEquals(t.rpcCalls[1], { name: 'billing_checkout_record', args: { p_ws: WS, p_user: 'user-1', p_subscription_id: 'sub_new', p_tier: 'solo',
    p_interval: 'month', p_consent_version: 'words-2', p_amount_minor: 149900, p_currency: 'INR', p_first_payment_at: null } });
});

Deno.test('no tick, old words, another price or another currency: refused with its own reason, Razorpay is not asked', async () => {
  const ok = { version: 'words-2', amountMinor: 149900, currency: 'INR', firstPaymentAt: null };
  for (const [consent, reason] of [[undefined, 'consent_required'], [{ ...ok, version: 'words-1' }, 'consent_changed'],
    [{ ...ok, amountMinor: 149800 }, 'price_changed'], [{ ...ok, currency: 'USD' }, 'price_changed']] as const) {
    // An unapproved try is there too: it must not be ended for a checkout that is refused.
    const t = setup({ prepare: prepared(null, ['sub_old']), subs: { sub_old: 'created' } });
    const res = await t.call({ ...good, consent });
    assertEquals([res.status, (await res.json()).error], [409, reason]);
    assertEquals([t.order, t.rpcCalls.length], [[], 1]);
  }
  assertEquals((await setup().call({ ...good, consent: { ...ok, amountMinor: 1.5 } })).status, 400);
  assertEquals((await setup().call({ ...good, consent: { ...ok, firstPaymentAt: 'soon' } })).status, 400);
  const { firstPaymentAt: _, ...old } = ok; // never silently taken as "today"
  assertEquals((await setup().call({ ...good, consent: old })).status, 400);
});

const TRIAL_END = '2099-12-30T00:00:00.123456+00:00';
const inTrial = (start_at: string | null, reuse: string | null = null) => ({
  data: { ...prepared(reuse, reuse ? [reuse] : []).data, start_at },
});

Deno.test('another first payment than the coach was shown: refused with the new one, Razorpay is not asked', async () => {
  const shown = (firstPaymentAt: string | null) => ({ ...good, consent: { version: 'words-2', amountMinor: 149900, currency: 'INR', firstPaymentAt } });
  for (const [start, seen] of [[null, TRIAL_END], [TRIAL_END, null], [TRIAL_END, '2099-12-29T00:00:00Z']] as const) {
    const t = setup({ prepare: inTrial(start) });
    const res = await t.call(shown(seen));
    assertEquals([res.status, await res.json()], [409, { error: 'first_payment_changed', firstPaymentAt: start }]);
    assertEquals([t.order, t.rpcCalls.length], [[], 1]);
  }
  // The same second, written in another way.
  const t = setup({ prepare: inTrial(TRIAL_END) });
  assertEquals((await t.call(shown('2099-12-30T00:00:00Z'))).status, 200);
  assertEquals(t.rpcCalls[1]!.args.p_first_payment_at, '2099-12-30T00:00:00Z');
});

Deno.test('the trial ended while Razorpay answered: refused while saving, and the new subscription is ended', async () => {
  const t = setup({ record: { error: { code: '55000', message: 'first_payment_changed' } } });
  const res = await t.call(good);
  assertEquals([res.status, await res.json(), t.cancelled], [409, { error: 'first_payment_changed' }, ['sub_new']]);
});

Deno.test('an unpaid subscription is only reused when its first payment is the one the coach was shown', async () => {
  const end = Math.floor(Date.parse(TRIAL_END) / 1000);
  const now = Math.floor(Date.now() / 1000);
  for (const [start, theirs, reused] of [[TRIAL_END, end, true], [TRIAL_END, end - 60, false], [TRIAL_END, null, false],
    [null, null, true], [null, now - 60, true], [null, end, false]] as const) {
    const t = setup({ prepare: inTrial(start, 'sub_same'), reuse: { id: 'sub_same', status: 'created', plan_id: 'plan_solo_m', start_at: theirs } });
    // Otherwise the old one is ended first, then a new one is made.
    const body = await (await t.call(good)).json();
    assertEquals([start, theirs, body.subscriptionId, t.cancelled], [start, theirs, reused ? 'sub_same' : 'sub_new', reused ? [] : ['sub_same']]);
  }
});

Deno.test('a reused checkout: the new tick is saved before it is handed out', async () => {
  const t = setup({ prepare: prepared('sub_same', ['sub_same']), subs: { sub_same: 'created' } });
  assertEquals((await (await t.call(good)).json()).subscriptionId, 'sub_same');
  assertEquals(t.rpcCalls[1]!.args.p_subscription_id, 'sub_same');
  assertEquals(t.rpcCalls[1]!.args.p_consent_version, 'words-2');
});

Deno.test('a reused checkout whose tick cannot be saved is not handed out, and not ended either', async () => {
  for (const [error, status, reason] of [[{ code: '55000', message: 'checkout_changed' }, 409, 'checkout_changed'], [{ code: 'XX000', message: 'boom' }, 500, 'retry']] as const) {
    const t = setup({ prepare: prepared('sub_same', ['sub_same']), subs: { sub_same: 'created' }, record: { error } });
    const res = await t.call(good);
    assertEquals([res.status, await res.json()], [status, { error: reason }]);
    assertEquals([t.cancelled, t.created.length], [[], 0]);
  }
});

Deno.test('refused while saving (words, price, country changed meanwhile): the reason is passed on and the new subscription is ended', async () => {
  for (const [code, message, reason] of [['55000', 'consent_changed', 'consent_changed'], ['22023', 'unknown_consent_version', 'consent_changed'],
    ['55000', 'price_changed', 'price_changed'], ['55000', 'country_not_supported', 'country_not_supported']] as const) {
    const t = setup({ record: { error: { code, message } } });
    const res = await t.call(good);
    assertEquals([res.status, (await res.json()).error], [409, reason]);
    assertEquals(t.cancelled, ['sub_new']);
  }
});

Deno.test('no approved words, or a country without paid plans: 409 with the reason, nothing created', async () => {
  for (const reason of ['consent_not_ready', 'country_not_supported']) {
    const t = setup({ prepare: { error: { code: '55000', message: reason } } });
    const res = await t.call(good);
    assertEquals([res.status, (await res.json()).error, t.created.length], [409, reason, 0]);
  }
});

Deno.test('the plan Razorpay names in its answer is saved with the checkout; without it, or if that fails, the checkout still works', async () => {
  for (const [o, plans] of [[{ planOf: 'plan_solo_m' }, [['sub_new', 'plan_solo_m']]], [{}, []], [{ planOf: 'plan_solo_m', planFails: true }, [['sub_new', 'plan_solo_m']]]] as const) {
    const t = setup(o);
    assertEquals([(await t.call(good)).status, t.plans], [200, plans.map((p) => [...p])]);
  }
  const refused = setup({ planOf: 'plan_solo_m', record: { error: { code: '55000', message: 'price_changed' } } });
  assertEquals([(await refused.call(good)).status, refused.plans], [409, []]);
});
