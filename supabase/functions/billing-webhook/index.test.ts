import { assertEquals, assert } from '@std/assert';
import { createHandler, storedMessage, supabaseStore, type ApplyResult, type BillingStore } from './index.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHandler as createRetry } from '../billing-retry/index.ts';
import { createRazorpayApi, hmacHex, keyModeProblem, type RazorpayApi, type RzpDispute, type RzpInvoice, type RzpPayment, type RzpSubscription } from '../_shared/razorpay.ts';

const SECRET = 'whsec_test_value';
const enc = new TextEncoder();

function fakeStore(over: Partial<{ ws: string | null; payWs: { workspaceId: string; subscriptionId: string | null } | null; tier: { amount_minor: number; market: 'inr' | 'usd' } | null; applyThrows: boolean; apply: ApplyResult; cancelFails: boolean; neverEnds: boolean }> = {}) {
  const events = new Map<string, { type: string; flag?: string; error?: string; attempts: number; retryAt?: Date; processed?: boolean }>();
  const applied: { ws: string; intent: string; facts: Record<string, unknown>; eventId: string }[] = [];
  const store: BillingStore = {
    storeEvent(e) {
      const old = events.get(e.id);
      if (old) return Promise.resolve(old.processed ? 'processed' : 'unprocessed');
      events.set(e.id, { type: e.type, attempts: 0 });
      return Promise.resolve('new');
    },
    workspaceForSubscription: () => Promise.resolve(over.ws === undefined ? 'ws-1' : over.ws),
    workspaceForPayment: () => Promise.resolve(over.payWs === undefined ? { workspaceId: 'ws-1', subscriptionId: 'sub_1' } : over.payWs),
    tierForPlan: () => Promise.resolve(over.tier === undefined ? { amount_minor: 149900, market: 'inr' } : over.tier),
    // Saved once a cancel was applied, as billing_apply does.
    endSaved: () => Promise.resolve(!over.neverEnds && applied.some((a) => a.intent === 'cancelled')),
    apply(ws, intent, facts, eventId) {
      if (over.applyThrows) return Promise.reject(new Error('billing_apply: 55000 billing is switched off'));
      applied.push({ ws, intent, facts, eventId });
      events.get(eventId)!.processed = true;
      return Promise.resolve(over.apply ?? { ok: true, status: 'active' });
    },
    markIgnored(id, flag) {
      const e = events.get(id)!;
      if (flag) e.flag = flag;
      e.processed = true;
      return Promise.resolve();
    },
    flagEvent(id, flag, error) {
      const e = events.get(id)!;
      e.flag = flag;
      e.error = error;
      return Promise.resolve();
    },
    markFailed(id, error, retryAt) {
      const e = events.get(id)!;
      e.error = error;
      e.attempts++;
      e.retryAt = retryAt;
      return Promise.resolve();
    },
  };
  return { store, events, applied };
}

function fakeApi(over: Partial<{ sub: RzpSubscription; pay: RzpPayment; invoiceSub: string | null; fail: boolean; dispute: RzpDispute; cancelFails: boolean; invoice: Partial<RzpInvoice>; invoices: RzpInvoice[] | Error }> = {}) {
  const calls: string[] = [];
  const api: RazorpayApi = {
    createSubscription: () => Promise.reject(new Error('not used by the webhook')),
    getPlan: () => Promise.reject(new Error('not used by the webhook')),
    getSubscription(id) {
      calls.push(`sub:${id}`);
      if (over.fail) return Promise.reject(new Error('razorpay subscriptions call failed (500)'));
      return Promise.resolve(over.sub ?? { id, plan_id: 'plan_solo_m', status: 'active', current_end: 1_800_000_000 });
    },
    getPayment(id) {
      calls.push(`pay:${id}`);
      return Promise.resolve(over.pay ?? { id, amount: 149900, currency: 'INR', status: 'captured', method: 'card', invoice_id: 'inv_1', created_at: 1_790_000_000 });
    },
    getInvoice(id) {
      calls.push(`inv:${id}`);
      return Promise.resolve({ id, subscription_id: over.invoiceSub === undefined ? 'sub_1' : over.invoiceSub, ...over.invoice });
    },
    getSubscriptionInvoices(id) {
      calls.push(`invoices:${id}`);
      return over.invoices instanceof Error ? Promise.reject(over.invoices) : Promise.resolve(over.invoices ?? []);
    },
    getDispute(id) {
      calls.push(`disp:${id}`);
      return Promise.resolve(over.dispute ?? { id, payment_id: 'pay_1', status: 'lost' });
    },
    cancelSubscriptionNow(id) {
      calls.push(`cancel:${id}`);
      return over.cancelFails ? Promise.reject(new Error('razorpay subscriptions call failed (500)')) : Promise.resolve();
    },
  };
  return { api, calls };
}

async function send(handler: (r: Request) => Promise<Response>, body: unknown, opts: { eventId?: string | null; signature?: string | null; raw?: string } = {}) {
  const raw = opts.raw ?? JSON.stringify(body);
  const signature = opts.signature === undefined ? await hmacHex(enc.encode(raw), SECRET) : opts.signature;
  const headers = new Headers();
  if (signature) headers.set('x-razorpay-signature', signature);
  if (opts.eventId !== null) headers.set('x-razorpay-event-id', opts.eventId ?? 'evt_1');
  return handler(new Request('https://x.test/billing-webhook', { method: 'POST', headers, body: raw }));
}

const chargedEvent = (extra: Record<string, unknown> = {}) => ({
  event: 'subscription.charged',
  created_at: 1_790_000_100,
  payload: { subscription: { entity: { id: 'sub_1', notes: { workspace_id: 'attacker-ws' } } }, payment: { entity: { id: 'pay_1' } } },
  ...extra,
});

function setup(storeOver = {}, apiOver = {}) {
  const s = fakeStore(storeOver);
  const a = fakeApi(apiOver);
  const handler = createHandler({ store: s.store, webhookSecret: SECRET, api: a.api, keyProblem: null, now: () => new Date('2026-12-18T10:00:00Z') });
  return { ...s, ...a, handler };
}

Deno.test('signature: good passes, bad / missing / empty secret / re-serialised body are 400 and store nothing', async () => {
  const t = setup();
  const body = chargedEvent();
  assertEquals((await send(t.handler, body, { signature: 'deadbeef' })).status, 400);
  assertEquals((await send(t.handler, body, { signature: null })).status, 400);
  // Signed over a different byte layout (pretty-printed) than what is sent: must fail.
  const sig = await hmacHex(enc.encode(JSON.stringify(body, null, 2)), SECRET);
  assertEquals((await send(t.handler, body, { signature: sig })).status, 400);
  const noSecret = createHandler({ store: t.store, webhookSecret: '', api: t.api, keyProblem: null });
  assertEquals((await send(noSecret, body)).status, 400);
  assertEquals(t.events.size, 0);
  assertEquals((await send(t.handler, body)).status, 200);
  assertEquals(t.events.size, 1);
});

Deno.test('signature is over the raw bytes (odd whitespace and key order still verify)', async () => {
  const t = setup();
  const raw = `{ "payload" : {"payment":{"entity":{"id":"pay_1"}},"subscription":{"entity":{"id":"sub_1"}}},\n"event":"subscription.charged" }`;
  assertEquals((await send(t.handler, null, { raw })).status, 200);
  assertEquals(t.applied.length, 1);
});

Deno.test('rejects non-POST, bad JSON, missing event id and missing event name', async () => {
  const t = setup();
  assertEquals((await t.handler(new Request('https://x.test/', { method: 'GET' }))).status, 405);
  assertEquals((await send(t.handler, null, { raw: 'not json' })).status, 400);
  assertEquals((await send(t.handler, chargedEvent(), { eventId: null })).status, 400);
  assertEquals((await send(t.handler, { payload: {} })).status, 400);
  assertEquals(t.events.size, 0);
});

Deno.test('duplicate event id: second delivery is 200, changes nothing, calls nothing', async () => {
  const t = setup();
  await send(t.handler, chargedEvent());
  const callsBefore = t.calls.length;
  const res = await send(t.handler, chargedEvent());
  assertEquals(res.status, 200);
  assertEquals((await res.json()).duplicate, true);
  assertEquals(t.applied.length, 1);
  assertEquals(t.calls.length, callsBefore);
});

Deno.test('duplicate of an event that was stored but never processed: processed now, not dropped (audit shared 1)', async () => {
  const t = setup();
  // First delivery was stored, then the function died before processing (no processed_at, no retry scheduled).
  t.events.set('evt_1', { type: 'subscription.charged', attempts: 0 });
  const res = await send(t.handler, chargedEvent());
  assertEquals(res.status, 200);
  assertEquals(t.applied.length, 1);
  // ...and a further delivery after it was processed changes nothing.
  assertEquals((await (await send(t.handler, chargedEvent())).json()).duplicate, true);
  assertEquals(t.applied.length, 1);
});

Deno.test('charged: re-fetches subscription, payment and invoice; facts come from the API, never from notes', async () => {
  const t = setup();
  await send(t.handler, chargedEvent());
  assertEquals(t.calls, ['sub:sub_1', 'pay:pay_1', 'inv:inv_1']);
  const a = t.applied[0]!;
  assertEquals(a.ws, 'ws-1');
  assertEquals(a.intent, 'charged');
  assertEquals(a.facts.plan_id, 'plan_solo_m');
  assertEquals(a.facts.period_end, new Date(1_800_000_000 * 1000).toISOString());
  assertEquals((a.facts.payment as Record<string, unknown>).amount_minor, 149900);
});

Deno.test('unknown subscription is flagged, never applied or created', async () => {
  const t = setup({ ws: null });
  assertEquals((await send(t.handler, chargedEvent())).status, 200);
  assertEquals(t.applied.length, 0);
  assertEquals(t.events.get('evt_1')!.flag, 'unknown_subscription');
  assertEquals(t.calls.length, 0);
});

Deno.test('re-fetch disagrees with a "charged" event (subscription halted since): the payment is still recorded, the state is refused', async () => {
  const t = setup({}, { sub: { id: 'sub_1', plan_id: 'plan_solo_m', status: 'halted', current_end: 1_800_000_000 } });
  await send(t.handler, chargedEvent());
  assertEquals(t.applied.length, 1);
  assertEquals([t.applied[0]!.intent, t.applied[0]!.facts.mismatch], ['charged', 'refetch_disagrees']);
  assertEquals((t.applied[0]!.facts.payment as { id: string }).id, 'pay_1');
});

Deno.test('re-fetch disagrees and the event names no payment: ignored and flagged', async () => {
  const t = setup({}, { sub: { id: 'sub_1', plan_id: 'plan_solo_m', status: 'halted', current_end: 1_800_000_000 } });
  await send(t.handler, { event: 'subscription.charged', payload: { subscription: { entity: { id: 'sub_1' } } } });
  assertEquals([t.applied.length, t.events.get('evt_1')!.flag], [0, 'refetch_disagrees']);
});

Deno.test('halted event with a halted subscription applies halted', async () => {
  const t = setup({}, { sub: { id: 'sub_1', plan_id: 'plan_solo_m', status: 'halted' } });
  await send(t.handler, { event: 'subscription.halted', payload: { subscription: { entity: { id: 'sub_1' } } } });
  assertEquals(t.applied[0]!.intent, 'halted');
});

Deno.test('payment of another subscription and uncaptured payment: flagged, nothing applied; wrong amount: recorded, state refused', async () => {
  let t = setup({}, { invoiceSub: 'sub_other' });
  await send(t.handler, chargedEvent());
  assertEquals([t.applied.length, t.events.get('evt_1')!.flag], [0, 'payment_not_of_subscription']);

  t = setup({}, { pay: { id: 'pay_1', amount: 149900, currency: 'INR', status: 'failed', invoice_id: 'inv_1' } });
  await send(t.handler, chargedEvent());
  assertEquals([t.applied.length, t.events.get('evt_1')!.flag], [0, 'payment_not_captured']);

  t = setup({}, { pay: { id: 'pay_1', amount: 100, currency: 'INR', status: 'captured', invoice_id: 'inv_1' } });
  await send(t.handler, chargedEvent());
  // A wrong amount is a pricing problem, not a reason to drop real money: recorded and invoiced, state refused.
  assertEquals([t.applied.length, t.applied[0]?.facts.mismatch], [1, 'amount_mismatch']);

  t = setup({}, { pay: { id: 'pay_1', amount: 149900, currency: 'USD', status: 'captured', invoice_id: 'inv_1' } });
  await send(t.handler, chargedEvent());
  assertEquals([t.applied.length, t.applied[0]?.facts.mismatch], [1, 'amount_mismatch']);
});

Deno.test('processing error (API down, billing switched off) still answers 200 after the event is stored, with a retry scheduled', async () => {
  let t = setup({}, { fail: true });
  assertEquals((await send(t.handler, chargedEvent())).status, 200);
  let e = t.events.get('evt_1')!;
  assertEquals([e.attempts, e.retryAt?.toISOString()], [1, '2026-12-18T10:05:00.000Z']);
  assert(e.error!.includes('failed (500)'));

  t = setup({ applyThrows: true });
  assertEquals((await send(t.handler, chargedEvent())).status, 200);
  e = t.events.get('evt_1')!;
  assertEquals(e.attempts, 1);
  assert(e.error!.includes('55000'));
});

Deno.test('key-mode refusal: event is stored and answered 200, nothing is fetched or applied', async () => {
  const s = fakeStore();
  const handler = createHandler({ store: s.store, webhookSecret: SECRET, api: null, keyProblem: 'a live key is refused outside production' });
  assertEquals((await send(handler, chargedEvent())).status, 200);
  assertEquals(s.applied.length, 0);
  assert(s.events.get('evt_1')!.error!.includes('live key'));
});

Deno.test('storing the event fails: 500 so Razorpay retries (the only 5xx)', async () => {
  const s = fakeStore();
  s.store.storeEvent = () => Promise.reject(new Error('db down'));
  const handler = createHandler({ store: s.store, webhookSecret: SECRET, api: null, keyProblem: null });
  assertEquals((await send(handler, chargedEvent())).status, 500);
});

Deno.test('refund.processed full: applies refund_full from the re-fetched payment and cancels the old subscription once lapsed', async () => {
  const t = setup({ apply: { ok: true, status: 'lapsed', flag: 'refund_full' } }, { pay: { id: 'pay_1', amount: 149900, amount_refunded: 149900 } });
  await send(t.handler, { event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', amount: 1 } } } });
  assertEquals(t.applied[0]!.intent, 'refund_full');
  assert(t.calls.includes('cancel:sub_1'));
});

Deno.test('refund.processed partial (body claims full): no lapse, no cancel', async () => {
  const t = setup({}, { pay: { id: 'pay_1', amount: 149900, amount_refunded: 1000 } });
  await send(t.handler, { event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', amount: 149900 } } } });
  assertEquals(t.applied[0]!.intent, 'ignore');
  assert(!t.calls.some((c) => c.startsWith('cancel')));
});

Deno.test('dispute lost applies dispute_lost; unknown payment is flagged', async () => {
  let t = setup({ apply: { ok: true, status: 'lapsed' } });
  await send(t.handler, { event: 'payment.dispute.lost', payload: { dispute: { entity: { id: 'disp_1', payment_id: 'pay_1' } } } });
  assertEquals(t.applied[0]!.intent, 'dispute_lost');
  t = setup({ payWs: null });
  await send(t.handler, { event: 'payment.dispute.lost', payload: { dispute: { entity: { id: 'disp_1', payment_id: 'pay_x' } } } });
  assertEquals([t.applied.length, t.events.get('evt_1')!.flag], [0, 'unknown_payment']);
});

Deno.test('unhandled event types are stored and left alone', async () => {
  const t = setup();
  await send(t.handler, { event: 'order.paid', payload: {} });
  assertEquals(t.applied.length, 0);
  assertEquals([t.events.get('evt_1')!.processed, t.events.get('evt_1')!.flag], [true, undefined]);
});

Deno.test('key-mode guard: live refused outside production, test refused in production, junk refused', () => {
  const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] });
  assertEquals(keyModeProblem(env({ RAZORPAY_KEY_ID: 'rzp_test_abc' })), null);
  assert(keyModeProblem(env({ RAZORPAY_KEY_ID: 'rzp_live_abc' }))!.includes('live key'));
  assert(keyModeProblem(env({ RAZORPAY_KEY_ID: 'rzp_live_abc', SOVAFIT_ENV: 'staging' }))!.includes('live key'));
  assertEquals(keyModeProblem(env({ RAZORPAY_KEY_ID: 'rzp_live_abc', SOVAFIT_ENV: 'production' })), null);
  assert(keyModeProblem(env({ RAZORPAY_KEY_ID: 'rzp_test_abc', SOVAFIT_ENV: 'production' }))!.includes('test key'));
  assert(keyModeProblem(env({}))!.includes('missing'));
  assert(keyModeProblem(env({ RAZORPAY_KEY_ID: 'sk_123' }))!.includes('not a Razorpay key'));
});

Deno.test('razorpay client: basic auth header, id is URL-encoded, error carries status only', async () => {
  let seen: { url: string; auth: string | null } | null = null;
  const fetchFn: typeof fetch = (input, init) => {
    seen = { url: String(input), auth: new Headers(init?.headers).get('authorization') };
    return Promise.resolve(new Response(JSON.stringify({ error: { description: 'secret customer detail' } }), { status: 404 }));
  };
  const api = createRazorpayApi('rzp_test_id', 'shh', fetchFn);
  let message = '';
  try {
    await api.getSubscription('sub/../x');
  } catch (e) {
    message = (e as Error).message;
  }
  assertEquals(seen!.url, 'https://api.razorpay.com/v1/subscriptions/sub%2F..%2Fx');
  assertEquals(seen!.auth, `Basic ${btoa('rzp_test_id:shh')}`);
  assertEquals(message, 'razorpay subscriptions call failed (404)');
});

Deno.test('dispute "lost" event but the dispute says otherwise (or another payment): no lapse', async () => {
  for (const dispute of [{ id: 'disp_1', payment_id: 'pay_1', status: 'won' }, { id: 'disp_1', payment_id: 'pay_other', status: 'lost' }]) {
    const t = setup({}, { dispute });
    await send(t.handler, { event: 'payment.dispute.lost', payload: { dispute: { entity: { id: 'disp_1', payment_id: 'pay_1' } } } });
    assertEquals([t.applied.length, t.events.get('evt_1')!.flag], [0, 'dispute_not_lost']);
  }
});

Deno.test('cancel after a full refund fails: the event is flagged cancel_failed, answer stays 200', async () => {
  const t = setup({ apply: { ok: true, status: 'lapsed' } }, { pay: { id: 'pay_1', amount: 100, amount_refunded: 100 }, cancelFails: true });
  const res = await send(t.handler, { event: 'refund.processed', payload: { refund: { entity: { id: 'r', payment_id: 'pay_1' } } } });
  assertEquals(res.status, 200);
  assertEquals(t.events.get('evt_1')!.flag, 'cancel_failed');
});

Deno.test('payment.captured before the payment is known: processed, no flag (not a needs-attention row)', async () => {
  const t = setup({ payWs: null });
  await send(t.handler, { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_9' } } } });
  assertEquals([t.events.get('evt_1')!.processed, t.events.get('evt_1')!.flag], [true, undefined]);
});

Deno.test('comped workspace: billing_apply result is passed through, event stored once', async () => {
  const t = setup({ apply: { ok: true, status: 'comped', flag: 'comped_with_subscription' } });
  assertEquals((await send(t.handler, chargedEvent())).status, 200);
  assertEquals(t.applied.length, 1);
});

Deno.test('subscription.activated without a payment applies charged with no payment facts', async () => {
  const t = setup();
  await send(t.handler, { event: 'subscription.activated', payload: { subscription: { entity: { id: 'sub_1' } } } });
  assertEquals(t.applied[0]!.intent, 'charged');
  assertEquals('payment' in t.applied[0]!.facts, false);
});

Deno.test('oversized body (declared or real) is 400 before it is read or stored', async () => {
  const t = setup();
  const big = 'x'.repeat(600 * 1024);
  assertEquals((await send(t.handler, null, { raw: big })).status, 400);
  const res = await t.handler(new Request('https://x.test/', { method: 'POST', headers: { 'content-length': String(600 * 1024) }, body: '{}' }));
  assertEquals(res.status, 400);
  assertEquals(t.events.size, 0);
});

Deno.test('ids with odd characters never reach a query (no filter injection)', async () => {
  const t = setup();
  await send(t.handler, { event: 'subscription.charged', payload: { subscription: { entity: { id: 'sub_1),workspace_id.not.is.null' } } } });
  assertEquals(t.applied.length, 0);
  assertEquals(t.events.get('evt_1')!.flag, 'no_subscription_id');
});

Deno.test('with defer, the answer comes before processing finishes', async () => {
  const s = fakeStore();
  const a = fakeApi();
  let pending: Promise<void> | null = null;
  const handler = createHandler({ store: s.store, webhookSecret: SECRET, api: a.api, keyProblem: null, defer: (w) => { pending = w; } });
  assertEquals((await send(handler, chargedEvent())).status, 200);
  await pending;
  assertEquals(s.applied.length, 1);
});

Deno.test('a Razorpay call that hangs is cut off by the timeout', async () => {
  const fetchFn: typeof fetch = (_i, init) => new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(new Error('aborted'))));
  const api = createRazorpayApi('rzp_test_id', 'shh', fetchFn);
  let failed = false;
  try { await api.getSubscription('sub_1'); } catch { failed = true; }
  assertEquals(failed, true);
});

Deno.test('supabaseStore: a checkout that was never linked is still found, so ending it by hand is saved', async () => {
  const admin = {
    from: (table: string) => {
      const data = table === 'billing_checkout_attempts' ? [{ workspace_id: 'ws-7' }] : [];
      const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => ok({ data, error: null }) };
      for (const m of ['select', 'eq', 'limit']) q[m] = () => q;
      return q;
    },
  } as unknown as Parameters<typeof supabaseStore>[0];
  assertEquals(await supabaseStore(admin).workspaceForSubscription('sub_never_linked'), 'ws-7');
});

Deno.test('supabaseStore: subscription lookup uses plain equality filters per column', async () => {
  const seen: string[] = [];
  const admin = {
    from: () => ({
      select: () => ({
        eq: (col: string, val: string) => { seen.push(`${col}=${val}`); return { limit: () => Promise.resolve({ data: col === 'replacement_subscription_id' ? [{ workspace_id: 'ws-9' }] : [], error: null }) }; },
      }),
    }),
  } as unknown as SupabaseClient;
  assertEquals(await supabaseStore(admin).workspaceForSubscription('sub_1'), 'ws-9');
  assertEquals(seen, ['razorpay_subscription_id=sub_1', 'replacement_subscription_id=sub_1']);
});

Deno.test('supabaseStore.markFailed: a failed read of the attempt count throws instead of resetting it to 1', async () => {
  let updated = false;
  const admin = {
    from: () => ({
      select: () => ({ eq: () => ({ limit: () => Promise.resolve({ data: null, error: { message: 'read failed' } }) }) }),
      update: () => { updated = true; return { eq: () => Promise.resolve({ error: null }) }; },
    }),
  } as unknown as SupabaseClient;
  let message = '';
  try { await supabaseStore(admin).markFailed('e1', 'x', new Date()); } catch (e) { message = (e as Error).message; }
  assertEquals(message, 'read failed');
  assertEquals(updated, false);
});

Deno.test('supabaseStore.storeEvent: new, processed and unprocessed repeats are told apart', async () => {
  const run = async (inserted: unknown[], processedAt: string | null) => {
    const admin = {
      from: () => ({
        upsert: () => ({ select: () => Promise.resolve({ data: inserted, error: null }) }),
        select: (cols: string) => {
          assertEquals(cols, 'processed_at');
          return { eq: () => ({ limit: () => Promise.resolve({ data: [{ processed_at: processedAt }], error: null }) }) };
        },
      }),
    } as unknown as SupabaseClient;
    return await supabaseStore(admin).storeEvent({ id: 'evt_1', type: 'subscription.charged', payload: {} });
  };
  assertEquals(await run([{ id: 'x' }], null), 'new');
  assertEquals(await run([], '2026-12-19T10:00:00Z'), 'processed');
  assertEquals(await run([], null), 'unprocessed');
});

Deno.test('supabaseStore.markIgnored only touches an event that is not processed yet', async () => {
  const seen: string[] = [];
  const q: Record<string, unknown> = {};
  q.eq = (c: string, v: string) => { seen.push(`eq ${c}=${v}`); return q; };
  q.is = (c: string, v: null) => { seen.push(`is ${c}=${v}`); return Promise.resolve({ error: null }); };
  const admin = { from: () => ({ update: () => q }) } as unknown as SupabaseClient;
  await supabaseStore(admin).markIgnored('evt_1', 'x');
  assertEquals(seen, ['eq razorpay_event_id=evt_1', 'is processed_at=null']);
});

Deno.test('a second paid subscription is cancelled at Razorpay and flagged (refund due once it charged)', async () => {
  const t = setup({ apply: { ok: true, status: 'active', reason: 'second_subscription' } });
  await send(t.handler, chargedEvent());
  assert(t.calls.includes('cancel:sub_1'));
  assertEquals(t.events.get('evt_1')!.flag, 'second_subscription_refund_due');
});

Deno.test('a second subscription whose cancel fails: the flag still says refund due, answer stays 200', async () => {
  const t = setup({ apply: { ok: true, status: 'active', reason: 'second_subscription' } }, { cancelFails: true });
  assertEquals((await send(t.handler, chargedEvent())).status, 200);
  assertEquals(t.events.get('evt_1')!.flag, 'second_subscription_cancel_failed_refund_due');
});

Deno.test('a second subscription on the authenticated event (no charge yet): cancelled, no refund due', async () => {
  const t = setup({ apply: { ok: true, status: 'authenticated', reason: 'second_subscription' } }, { sub: { id: 'sub_1', status: 'authenticated', plan_id: 'plan_1' } });
  await send(t.handler, { event: 'subscription.authenticated', created_at: 1_790_000_100, payload: { subscription: { entity: { id: 'sub_1' } } } });
  assert(t.calls.includes('cancel:sub_1'));
  assertEquals(t.events.get('evt_1')!.flag, 'second_subscription_cancelled');
});

Deno.test('a charge that waits for an open cancel request: the event is left as billing_apply set it', async () => {
  const t = setup({ apply: { ok: false, status: 'active', reason: 'cancel_in_progress' } });
  assertEquals((await send(t.handler, chargedEvent())).status, 200);
  assertEquals(t.applied.length, 1);
  const e = t.events.get('evt_1')!;
  assertEquals([e.flag, e.error, e.attempts, e.retryAt], [undefined, undefined, 0, undefined]);
  assert(!t.calls.some((c) => c.startsWith('cancel:')));
});

Deno.test('the usual charge is not cancelled', async () => {
  const t = setup({ apply: { ok: true, status: 'active' } });
  await send(t.handler, chargedEvent());
  assert(!t.calls.some((c) => c.startsWith('cancel')));
});

// Cancels, periods and refunds -------------------------------------------------------------------------------------------
const iso = (s: number) => new Date(s * 1000).toISOString();
const ended = { id: 'sub_1', plan_id: 'plan_solo_m', status: 'cancelled', current_end: 1_800_000_000, ended_at: 1_790_000_050 };
const subEvent = (type: string) => ({ event: type, created_at: 1_790_000_100, payload: { subscription: { entity: { id: 'sub_1' } } } });
const refundEvent = { event: 'refund.processed', created_at: 1_790_000_100, payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1' } } } };
const refunded: RzpPayment = { id: 'pay_1', amount: 149900, amount_refunded: 149900, currency: 'INR', status: 'refunded', invoice_id: 'inv_1' };
const paidInvoice = (n: number, start: number, end: number, over: Partial<RzpInvoice> = {}): RzpInvoice => ({ id: `inv_${n}`, subscription_id: 'sub_1', payment_id: `pay_${n}`, status: 'paid', billing_start: start, billing_end: end, paid_at: start, ...over });

Deno.test('cancelled and completed carry the time Razorpay ended the subscription; other events do not', async () => {
  for (const status of ['cancelled', 'completed']) {
    const t = setup({}, { sub: { ...ended, status } });
    await send(t.handler, subEvent(`subscription.${status}`));
    assertEquals([t.applied[0]!.intent, t.applied[0]!.facts.ended_at], [status, iso(1_790_000_050)]);
  }
  const t = setup();
  await send(t.handler, chargedEvent());
  assertEquals('ended_at' in t.applied[0]!.facts, false);
});

Deno.test('a cancelled event for a subscription that expired is applied as cancelled', async () => {
  const t = setup({}, { sub: { ...ended, status: 'expired', ended_at: null } });
  await send(t.handler, subEvent('subscription.cancelled'));
  assertEquals([t.applied[0]!.intent, t.applied[0]!.facts.ended_at], ['cancelled', null]);
});

Deno.test('a charge carries its invoice period and the time the invoice was paid; missing dates are null, not guessed', async () => {
  let t = setup({}, { invoice: { billing_start: 1000, billing_end: 2000, paid_at: 1500 } });
  await send(t.handler, chargedEvent());
  let pay = t.applied[0]!.facts.payment as Record<string, unknown>;
  assertEquals([pay.period_start, pay.period_end, pay.invoice_paid_at], [iso(1000), iso(2000), iso(1500)]);
  t = setup();
  await send(t.handler, chargedEvent());
  pay = t.applied[0]!.facts.payment as Record<string, unknown>;
  assertEquals([pay.period_start, pay.period_end, pay.invoice_paid_at], [null, null, null]);
});

Deno.test('charged, but cancelled by now: the cancel is saved first, then the charge without a mismatch', async () => {
  const t = setup({}, { sub: ended });
  await send(t.handler, chargedEvent());
  assertEquals(t.applied.map((a) => [a.intent, a.eventId, a.facts.mismatch]), [['cancelled', 'cancel_seen_sub_1', undefined], ['charged', 'evt_1', undefined]]);
  assertEquals(t.applied[0]!.facts.ended_at, iso(1_790_000_050));
  // A second charge on it does not save the cancel again.
  await send(t.handler, chargedEvent(), { eventId: 'evt_2' });
  assertEquals(t.applied.map((a) => a.intent), ['cancelled', 'charged', 'charged']);
});

Deno.test('charged, cancelled by now, but the cancel could not be saved: recorded, the state is refused as before', async () => {
  const t = setup({ neverEnds: true }, { sub: ended });
  await send(t.handler, chargedEvent());
  assertEquals([t.applied[1]!.intent, t.applied[1]!.facts.mismatch], ['charged', 'refetch_disagrees']);
});

Deno.test('charged, but completed or halted by now: recorded, the state is refused, no cancel is invented', async () => {
  for (const status of ['completed', 'halted']) {
    const t = setup({}, { sub: { ...ended, status } });
    await send(t.handler, chargedEvent());
    assertEquals(t.applied.map((a) => [a.intent, a.facts.mismatch]), [['charged', 'refetch_disagrees']]);
  }
});

Deno.test('a wrong amount is the reason shown, also when the subscription has ended', async () => {
  const t = setup({}, { sub: ended, pay: { id: 'pay_1', amount: 100, currency: 'INR', status: 'captured', invoice_id: 'inv_1' } });
  await send(t.handler, chargedEvent());
  assertEquals(t.applied.map((a) => a.facts.mismatch), ['amount_mismatch']);
});

Deno.test('charge event of a payment refunded since: recorded as refunded, starts no plan', async () => {
  const t = setup({}, { pay: refunded });
  await send(t.handler, chargedEvent());
  const facts = t.applied[0]!.facts;
  assertEquals([t.applied[0]!.intent, facts.mismatch, (facts.payment as Record<string, unknown>).status], ['charged', 'payment_refunded', 'refunded']);
});

Deno.test('full refund: sends the payments Razorpay lists for that period or later, not the earlier ones', async () => {
  const t = setup({}, { pay: refunded, invoices: [paidInvoice(3, 3000, 4000), paidInvoice(2, 2100, 3000), paidInvoice(1, 2000, 3000), paidInvoice(0, 1000, 2000), paidInvoice(9, 2000, 3000, { status: 'issued', payment_id: null })] });
  await send(t.handler, refundEvent);
  assertEquals(t.applied[0]!.facts.period_payment_ids, ['pay_3', 'pay_2', 'pay_1']);
});

Deno.test('full refund with a list that proves nothing: null, so billing_apply only flags it', async () => {
  const mine = paidInvoice(1, 2000, 3000);
  for (const invoices of [
    [], [paidInvoice(2, 2000, 3000)], [{ ...mine, billing_end: null }], [mine, paidInvoice(2, 2000, 3000, { billing_start: null })],
    [mine, paidInvoice(2, 2000, 3000, { payment_id: null })], [mine, ...Array.from({ length: 99 }, (_, i) => paidInvoice(i + 10, 1000, 2000))],
  ]) {
    const t = setup({}, { pay: refunded, invoices });
    await send(t.handler, refundEvent);
    assertEquals([t.applied[0]!.intent, t.applied[0]!.facts.period_payment_ids], ['refund_full', null]);
  }
});

Deno.test('full refund, the invoice list cannot be read: nothing changes and it is tried again later', async () => {
  const t = setup({}, { pay: refunded, invoices: new Error('razorpay invoices call failed (500)') });
  assertEquals((await send(t.handler, refundEvent)).status, 200);
  assertEquals([t.applied.length, t.events.get('evt_1')!.attempts], [0, 1]);
});

Deno.test('a refund that ended the plan of an already ended subscription: no second cancel, the refund flag stays', async () => {
  for (const status of ['cancelled', 'completed']) {
    const t = setup({ apply: { ok: true, status: 'lapsed', flag: 'refund_full' } }, { pay: refunded, sub: { ...ended, status }, cancelFails: true });
    await send(t.handler, refundEvent);
    assertEquals([t.calls.some((c) => c.startsWith('cancel:')), t.events.get('evt_1')!.flag], [false, undefined]);
  }
  // The subscription can't be read: cancel anyway, so it can't keep charging.
  const t = setup({ apply: { ok: true, status: 'lapsed' } }, { pay: refunded, fail: true });
  await send(t.handler, refundEvent);
  assert(t.calls.includes('cancel:sub_1'));
});

Deno.test('supabaseStore.endSaved: only a confirmed request for that subscription counts', async () => {
  const seen: string[] = [];
  const store = (data: unknown[]) => {
    const q: Record<string, unknown> = { limit: () => Promise.resolve({ data, error: null }) };
    q.eq = (c: string, v: string) => { seen.push(`${c}=${v}`); return q; };
    return supabaseStore({ from: () => ({ select: () => q }) } as unknown as SupabaseClient);
  };
  assertEquals([await store([{ id: 'r' }]).endSaved('sub_1'), await store([]).endSaved('sub_1')], [true, false]);
  assertEquals(seen.slice(0, 2), ['razorpay_subscription_id=sub_1', 'status=confirmed']);
});

// What is stored of a message ------------------------------------------------------------------------------------------
/** A made-up message with everything Razorpay may send about a person and their card. */
const fullMessage = (type: string, over: { created_at?: unknown; subId?: unknown; payId?: unknown; disputeId?: unknown } = {}) => ({
  entity: 'event',
  account_id: 'acc_PRIVATE',
  event: type,
  contains: ['subscription', 'payment'],
  created_at: 'created_at' in over ? over.created_at : 1_790_000_100,
  payload: {
    subscription: { entity: { id: 'subId' in over ? over.subId : 'sub_1', customer_id: 'cust_PRIVATE', plan_id: 'plan_PRIVATE', status: 'active', notes: { workspace_id: 'PRIVATE' } } },
    payment: {
      entity: {
        id: 'payId' in over ? over.payId : 'pay_1', amount: 149900, method: 'card', email: 'PRIVATE@example.com', contact: '+910000000000PRIVATE', vpa: 'PRIVATE@upi', bank: 'PRIVATE',
        wallet: 'PRIVATE', card_id: 'card_PRIVATE', card: { id: 'card_PRIVATE', name: 'PRIVATE', last4: '4242', network: 'Visa', issuer: 'PRIVATE' },
        notes: { address: 'PRIVATE' }, billing_address: { line1: 'PRIVATE' }, acquirer_data: { rrn: 'PRIVATE' }, token_id: 'token_PRIVATE', ip: 'PRIVATE',
      },
    },
    refund: { entity: { id: 'rfnd_PRIVATE', payment_id: 'pay_1', amount: 149900, notes: { why: 'PRIVATE' } } },
    dispute: { entity: { id: 'disputeId' in over ? over.disputeId : 'disp_1', payment_id: 'pay_1', reason_description: 'PRIVATE', evidence: { summary: 'PRIVATE' } } },
    customer: { entity: { id: 'cust_PRIVATE', name: 'PRIVATE', email: 'PRIVATE@example.com' } },
  },
});
const EVENT_TYPES = [
  'subscription.authenticated', 'subscription.activated', 'subscription.charged', 'subscription.pending', 'subscription.halted', 'subscription.cancelled',
  'subscription.completed', 'subscription.updated', 'subscription.paused', 'subscription.resumed', 'payment.captured', 'payment.failed', 'refund.processed', 'refund.failed',
  'payment.dispute.created', 'payment.dispute.won', 'payment.dispute.lost', 'payment.dispute.closed', 'order.paid',
];

Deno.test('stored message: only the ids and the time, nothing about the person or how they paid', async () => {
  for (const type of EVENT_TYPES) {
    const t = setup();
    const kept: unknown[] = [];
    const storeEvent = t.store.storeEvent.bind(t.store);
    t.store.storeEvent = (e) => {
      if (e.id === 'evt_1') kept.push(e.payload);
      return storeEvent(e);
    };
    assertEquals((await send(t.handler, fullMessage(type))).status, 200);
    assertEquals(kept, [{
      created_at: 1_790_000_100,
      payload: {
        subscription: { entity: { id: 'sub_1' } },
        payment: { entity: { id: 'pay_1' } },
        refund: { entity: { payment_id: 'pay_1' } },
        dispute: { entity: { id: 'disp_1', payment_id: 'pay_1' } },
      },
    }], type);
  }
});

Deno.test('stored message: a field with an allowed name but another content is left out', () => {
  assertEquals(storedMessage(fullMessage('subscription.charged', { created_at: 'PRIVATE', subId: { name: 'PRIVATE' }, payId: 'PRIVATE@example.com', disputeId: '+91 PRIVATE' })), {
    payload: { refund: { entity: { payment_id: 'pay_1' } }, dispute: { entity: { payment_id: 'pay_1' } } },
  });
  for (const body of [{}, { payload: null }, { payload: 'PRIVATE' }, { payload: [{ entity: { id: 'x' } }] }, { payload: { payment: 'PRIVATE' } }]) assertEquals(storedMessage(body), { payload: {} });
});

Deno.test('first try and retry from the stored part end exactly as with the full message, for every event type', async () => {
  const api = [
    {}, { fail: true }, { sub: ended }, { sub: { ...ended, status: 'halted' } }, { pay: refunded }, { invoiceSub: 'sub_other' },
    { dispute: { id: 'disp_1', payment_id: 'pay_1', status: 'won' } },
  ];
  const stores = [{}, { ws: null, payWs: null }, { applyThrows: true }, { apply: { ok: true, status: 'lapsed' } }, { apply: { ok: false, reason: 'second_subscription' } }];
  const messages = [{}, { created_at: undefined }, { created_at: 'soon' }, { created_at: -1 }, { created_at: 1e20 }, { subId: undefined }, { subId: 'sub 1' }, { payId: undefined }, { payId: 'pay,1' }, { disputeId: undefined }];
  let compared = 0;
  const log = console.error;
  console.error = () => {}; // most of these cases fail on purpose
  try {
    for (const type of EVENT_TYPES) {
      for (const a of api) {
        for (const s of stores) {
          for (const m of messages) {
            const full = fullMessage(type, m);
            // As the code did with the whole message, before only a part was stored.
            const old = setup(s, a);
            await old.store.storeEvent({ id: 'evt_1', type, payload: full });
            let error: string | null = null;
            try {
              const at = full.created_at;
              await old.handler.process('evt_1', type, full.payload, typeof at === 'number' && at > 0 ? new Date(at * 1000).toISOString() : null);
            } catch (e) {
              error = (e as Error).message;
            }
            // The webhook's own first try.
            const first = setup(s, a);
            assertEquals((await send(first.handler, full)).status, 200);
            // The retry job, from the row as the database gives it back.
            const again = setup(s, a);
            await again.store.storeEvent({ id: 'evt_1', type, payload: null });
            const failed: string[] = [];
            const row = { razorpay_event_id: 'evt_1', event_type: type, payload: JSON.parse(JSON.stringify(storedMessage(full))), received_at: '', attempts: 1 };
            const retry = createRetry({
              supabaseAdmin: { rpc: () => Promise.resolve({ data: [row], error: null }) } as unknown as SupabaseClient,
              cronSecret: 'c',
              process: again.handler.process,
              markFailed: (_id, reason) => Promise.resolve(void failed.push(reason)),
            });
            assertEquals((await retry(new Request('http://x/', { method: 'POST', headers: { 'x-billing-secret': 'c' } }))).status, 200);

            const what = JSON.stringify([type, a, s, m]);
            const done = (t: typeof old) => [t.calls, t.applied, t.events.get('evt_1')!.flag, t.events.get('evt_1')!.processed, [...t.events.keys()]];
            assertEquals(done(first), done(old), what);
            assertEquals(done(again), done(old), what);
            assertEquals(failed, error === null ? [] : [error], what);
            assertEquals(first.events.get('evt_1')!.attempts, error === null ? 0 : 1, what);
            compared++;
          }
        }
      }
    }
  } finally {
    console.error = log;
  }
  assertEquals(compared, 19 * 7 * 5 * 10);
});
