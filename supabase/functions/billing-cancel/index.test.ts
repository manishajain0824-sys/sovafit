import { assert, assertEquals } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHandler, supabaseCancelDb, type CancelDb, type Opened } from './index.ts';
import { createRazorpayApi, keyModeProblem, type RazorpayApi, type RzpInvoice, type RzpSubscription } from '../_shared/razorpay.ts';

const WS = '11111111-1111-4111-8111-111111111111';
const END = '2027-01-10T00:00:00.000Z';
const OPEN: Opened = { state: 'open', request_id: 'req-1', subscription_id: 'sub_1', requested_at: '2026-12-26T10:00:00Z' };

type Read = string | Error; // a subscription status, or a failed read
interface Options {
  user?: boolean; coach?: boolean; coachError?: boolean; ws?: string | null; opened?: Opened; openThrows?: boolean; noApi?: boolean;
  reads?: Read[]; cancelFails?: string; invoices?: RzpInvoice[] | Error; saved?: string[];
  stored?: 'new' | 'processed' | 'unprocessed'; processFails?: string; savedEnd?: { periodEnd: string | null } | undefined; savedEndThrows?: boolean;
}

function setup(o: Options = {}) {
  const calls: string[] = []; // in order: what was asked of Razorpay, the database and the event store
  const stored: { id: string; type: string; payload: unknown }[] = [];
  const failed: string[] = [];
  const sleeps: number[] = [];
  const reads = [...(o.reads ?? ['active', 'cancelled'])];
  let applied = false;
  const caller = {
    auth: { getUser: () => Promise.resolve(o.user === false ? { data: { user: null }, error: { message: 'bad' } } : { data: { user: { id: 'user-1' } }, error: null }) },
    rpc: (name: string, args: { ws: string }) => {
      calls.push(`${name}:${args.ws}`);
      return Promise.resolve(o.coachError ? { data: null, error: { code: 'XX000', message: 'x' } } : { data: o.coach ?? true, error: null });
    },
  } as unknown as SupabaseClient;
  const db: CancelDb = {
    workspaceOf: () => Promise.resolve(o.ws === undefined ? WS : o.ws),
    open: (ws, user) => {
      calls.push(`open:${ws}:${user}`);
      return o.openThrows ? Promise.reject(new Error('billing_cancel_open: P0002')) : Promise.resolve(o.opened ?? OPEN);
    },
    savedPayments: () => Promise.resolve(o.saved ?? []),
    savedEnd: () => (o.savedEndThrows ? Promise.reject(new Error('db down')) : Promise.resolve('savedEnd' in o ? o.savedEnd : applied ? { periodEnd: END } : undefined)),
  };
  const api = {
    getSubscription: (id: string): Promise<RzpSubscription> => {
      const r = reads.length > 1 ? reads.shift()! : reads[0]!;
      calls.push('read');
      return r instanceof Error ? Promise.reject(r) : Promise.resolve({ id, status: r });
    },
    getSubscriptionInvoices: () => {
      calls.push('invoices');
      return o.invoices instanceof Error ? Promise.reject(o.invoices) : Promise.resolve(o.invoices ?? []);
    },
    cancelSubscriptionNow: (id: string) => {
      calls.push(`cancel:${id}`);
      return o.cancelFails ? Promise.reject(new Error(o.cancelFails)) : Promise.resolve();
    },
  } as unknown as RazorpayApi;
  const handler = createHandler({
    createCallerClient: () => caller, db,
    store: {
      storeEvent: (e) => { stored.push(e); return Promise.resolve(o.stored ?? 'new'); },
      markFailed: (id) => { failed.push(id); return Promise.resolve(); },
    },
    process: (id, type) => {
      calls.push(`process:${id}:${type}`);
      if (o.processFails && id.startsWith(o.processFails)) return Promise.reject(new Error('apply failed'));
      if (id.startsWith('cancel_req')) applied = true;
      return Promise.resolve();
    },
    api: o.noApi ? null : api, keyProblem: o.noApi ? 'a live key is refused outside production' : null,
    now: () => new Date('2026-12-26T10:00:00Z'), sleep: (ms) => { sleeps.push(ms); return Promise.resolve(); },
  });
  const call = (init: RequestInit = {}) => handler(new Request('https://x.test/', { method: 'POST', headers: { Authorization: 'Bearer jwt' }, ...init }));
  const cancels = () => calls.filter((c) => c.startsWith('cancel:')).length;
  return { call, calls, stored, failed, sleeps, cancels };
}

Deno.test('cancels: request opened, read, cancelled, proven by a read, saved through a stored event, answered from what is saved', async () => {
  const t = setup();
  const res = await t.call();
  assertEquals([res.status, await res.json()], [200, { state: 'cancelled', periodEnd: END }]);
  assertEquals(t.calls, [`is_coach_of:${WS}`, `open:${WS}:user-1`, 'read', 'invoices', 'cancel:sub_1', 'read', 'process:cancel_req-1:subscription.cancelled']);
  assertEquals(t.stored[0]!.payload, { event: 'subscription.cancelled', created_at: Date.parse('2026-12-26T10:00:00Z') / 1000, payload: { subscription: { entity: { id: 'sub_1' } } } });
});

Deno.test('a workspace, subscription or date in the body is ignored', async () => {
  const t = setup();
  const res = await t.call({ body: JSON.stringify({ workspaceId: 'other', subscription_id: 'sub_evil', requested_at: '2020-01-01' }) });
  assertEquals(res.status, 200);
  assert(!JSON.stringify([t.calls, t.stored]).match(/other|evil|2020/));
});

Deno.test('no sign-in, no workspace, no two-step and a failed check: refused before anything is opened', async () => {
  assertEquals((await setup().call({ method: 'GET' })).status, 405);
  for (const [o, init, status] of [
    [{}, { headers: {} }, 401], [{ user: false }, {}, 401], [{ ws: null }, {}, 403], [{ coach: false }, {}, 403], [{ coachError: true }, {}, 403],
  ] as [Options, RequestInit, number][]) {
    const t = setup(o);
    assertEquals((await t.call(init)).status, status);
    assertEquals([t.calls.filter((c) => !c.startsWith('is_coach_of')), t.stored], [[], []]);
  }
});

Deno.test('staff, switch off, comped, nothing to cancel and too many tries: refused, Razorpay is never called', async () => {
  for (const reason of ['forbidden', 'billing_disabled', 'cancel_disabled', 'comped', 'nothing_to_cancel', 'too_many_attempts']) {
    const t = setup({ opened: { state: 'refused', reason } });
    const res = await t.call();
    assertEquals([res.status, await res.json()], [reason === 'forbidden' ? 403 : 409, { error: reason }]);
    assertEquals([t.calls.includes('read'), t.cancels()], [false, 0]);
  }
});

Deno.test('wrong key mode: refused before a request is opened', async () => {
  const t = setup({ noApi: true });
  assertEquals((await t.call()).status, 500);
  assert(!t.calls.some((c) => c.startsWith('open')));
  assert(keyModeProblem({ get: (k) => ({ RAZORPAY_KEY_ID: 'rzp_live_x' } as Record<string, string>)[k] })!.includes('live key'));
});

Deno.test('the database fails while opening: 500, Razorpay is never called', async () => {
  const t = setup({ openThrows: true });
  assertEquals([(await t.call()).status, t.cancels()], [500, 0]);
});

Deno.test('already cancelled with us: the same answer and date, no Razorpay call, no event', async () => {
  const t = setup({ opened: { state: 'already_cancelled', period_end: END } });
  assertEquals(await (await t.call()).json(), { state: 'cancelled', periodEnd: END });
  assertEquals([t.calls.includes('read'), t.cancels(), t.stored.length], [false, 0, 0]);
});

Deno.test('already cancelled or completed at Razorpay: saved, no second cancel', async () => {
  for (const status of ['cancelled', 'completed']) {
    const t = setup({ reads: [status] });
    assertEquals((await t.call()).status, 200);
    assertEquals([t.cancels(), t.stored[0]!.type], [0, `subscription.${status}`]);
  }
});

Deno.test('expired (never approved in time) can never charge: it counts as ended, saved as cancelled', async () => {
  const t = setup({ reads: ['expired'] });
  assertEquals((await t.call()).status, 200);
  assertEquals([t.cancels(), t.stored[0]!.type], [0, 'subscription.cancelled']);
});

Deno.test('a plan whose payment failed for good (halted) is cancelled like any other; no paid time in the answer', async () => {
  const t = setup({ reads: ['halted', 'cancelled'], savedEnd: { periodEnd: null } });
  assertEquals(await (await t.call()).json(), { state: 'cancelled', periodEnd: null });
  assertEquals(t.cancels(), 1);
  // Twice in a row: the database knows it is over.
  const again = setup({ opened: { state: 'already_cancelled', period_end: null } });
  assertEquals(await (await again.call()).json(), { state: 'cancelled', periodEnd: null });
  assertEquals(again.cancels(), 0);
});

Deno.test('Razorpay refuses to cancel a halted subscription: unconfirmed, never "cancelled"', async () => {
  const t = setup({ reads: ['halted'], cancelFails: 'razorpay subscriptions call failed (400)' });
  assertEquals(await (await t.call()).json(), { state: 'unconfirmed' });
});

Deno.test('the cancel answer is lost (timeout, 500, or "already cancelled" 400) but a read says cancelled: cancelled', async () => {
  for (const cancelFails of ['The signal timed out', 'razorpay subscriptions call failed (500)', 'razorpay subscriptions call failed (400)']) {
    const t = setup({ cancelFails, reads: ['active', new Error('timeout'), 'active', 'cancelled'] });
    assertEquals(await (await t.call()).json(), { state: 'cancelled', periodEnd: END });
    assertEquals([t.cancels(), t.sleeps], [1, [1000, 2000]]);
  }
});

Deno.test('no proof (still active, unreadable, unknown status, even after a 200): unconfirmed, nothing stored, never "failed"', async () => {
  for (const o of [
    { cancelFails: 'timeout', reads: ['active'] }, { cancelFails: 'razorpay subscriptions call failed (400)', reads: ['active'] },
    { cancelFails: 'timeout', reads: [new Error('down')] }, { reads: ['active'] }, { reads: ['a_new_status'] },
  ] as Options[]) {
    const t = setup(o);
    const res = await t.call();
    assertEquals([res.status, await res.json()], [202, { state: 'unconfirmed' }]);
    assertEquals([t.cancels(), t.stored.length], [1, 0]);
    assert(!t.calls.some((c) => c.includes('failed')));
  }
});

Deno.test('Razorpay answers with another subscription: not proof', async () => {
  const api = { getSubscription: () => Promise.resolve({ id: 'sub_other', status: 'cancelled' }), getSubscriptionInvoices: () => Promise.resolve([]), cancelSubscriptionNow: () => Promise.resolve() } as unknown as RazorpayApi;
  const caller = { auth: { getUser: () => Promise.resolve({ data: { user: { id: 'u' } }, error: null }) }, rpc: () => Promise.resolve({ data: true, error: null }) } as unknown as SupabaseClient;
  const handler = createHandler({
    createCallerClient: () => caller, api, keyProblem: null, sleep: () => Promise.resolve(),
    db: { workspaceOf: () => Promise.resolve(WS), open: () => Promise.resolve(OPEN), savedPayments: () => Promise.resolve([]), savedEnd: () => Promise.reject(new Error('not reached')) },
    store: { storeEvent: () => Promise.reject(new Error('not reached')), markFailed: () => Promise.resolve() }, process: () => Promise.resolve(),
  });
  assertEquals((await handler(new Request('https://x.test/', { method: 'POST', headers: { Authorization: 'Bearer jwt' } }))).status, 202);
});

Deno.test('cancelled at Razorpay but not saved: "saving", left for the retry job, never reported as cancelled', async () => {
  const t = setup({ processFails: 'cancel_req' });
  const res = await t.call();
  assertEquals([res.status, await res.json()], [202, { state: 'saving' }]);
  assertEquals(t.failed, ['cancel_req-1']);
  assertEquals((await setup({ savedEnd: undefined }).call()).status, 202);
  assertEquals((await setup({ savedEndThrows: true }).call()).status, 202);
});

Deno.test('a second tab whose event is already processed: the same answer, not processed twice', async () => {
  const t = setup({ reads: ['cancelled'], stored: 'processed', savedEnd: { periodEnd: END } });
  assertEquals(await (await t.call()).json(), { state: 'cancelled', periodEnd: END });
  assert(!t.calls.some((c) => c.startsWith('process')));
});

Deno.test('a plan chosen in the trial: no payments to look for, no paid time in the answer', async () => {
  const t = setup({ reads: ['authenticated', 'cancelled'], savedEnd: { periodEnd: null } });
  assertEquals(await (await t.call()).json(), { state: 'cancelled', periodEnd: null });
  assert(!t.calls.includes('invoices'));
});

const inv = (n: number, over: Partial<RzpInvoice> = {}): RzpInvoice => ({ id: `inv_${n}`, subscription_id: 'sub_1', payment_id: `pay_${n}`, status: 'paid', billing_start: n * 1000, billing_end: n * 1000 + 1000, paid_at: n * 1000, ...over });

Deno.test('payments we have not seen are recorded before the cancel, oldest first; saved, unpaid and undated ones are not', async () => {
  const t = setup({ invoices: [inv(4), inv(3), inv(2), inv(5, { status: 'issued' }), inv(6, { billing_start: null }), inv(7, { subscription_id: 'sub_x' })], saved: ['pay_2'] });
  assertEquals((await t.call()).status, 200);
  assertEquals(t.calls.slice(3), ['invoices', 'process:cancel_pay_pay_3:subscription.charged', 'process:cancel_pay_pay_4:subscription.charged', 'cancel:sub_1', 'read', 'process:cancel_req-1:subscription.cancelled']);
  assertEquals(t.stored[0]!.payload, { event: 'subscription.charged', created_at: 3000, payload: { subscription: { entity: { id: 'sub_1' } }, payment: { entity: { id: 'pay_3' } } } });
});

Deno.test('unseen payments never hold up the cancel: a failed list or a failed save still cancels', async () => {
  const list = setup({ invoices: new Error('down') });
  assertEquals([(await list.call()).status, list.cancels()], [200, 1]);
  const save = setup({ invoices: [inv(3)], processFails: 'cancel_pay' });
  assertEquals([(await save.call()).status, save.cancels(), save.failed], [200, 1, ['cancel_pay_pay_3']]);
});

// The database side ------------------------------------------------------------------------------------------------------
type Result = { data?: unknown; error?: { code?: string; message: string } | null };
function fakeAdmin(results: Record<string, Result>) {
  const seen: string[] = [];
  const admin = {
    rpc: (name: string, args: unknown) => { seen.push(`${name} ${JSON.stringify(args)}`); return Promise.resolve({ data: null, error: null, ...results[name] }); },
    from: (table: string) => {
      const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => ok({ data: [], error: null, ...results[table] }) };
      for (const m of ['select', 'eq', 'in', 'order', 'limit']) q[m] = (...a: unknown[]) => { seen.push(`${table}.${m} ${JSON.stringify(a)}`); return q; };
      return q;
    },
  } as unknown as SupabaseClient;
  return { db: supabaseCancelDb(admin, () => new Date('2026-12-26T10:00:00Z')), seen };
}

Deno.test('workspaceOf: the same workspace the coach website shows, by the signed-in user', async () => {
  const t = fakeAdmin({ workspace_members: { data: [{ workspace_id: WS }] } });
  assertEquals(await t.db.workspaceOf('user-1'), WS);
  assertEquals(t.seen.slice(1), ['workspace_members.eq ["user_id","user-1"]', 'workspace_members.in ["role",["owner","staff"]]', 'workspace_members.order ["created_at",{"ascending":true}]', 'workspace_members.limit [1]']);
  assertEquals(await fakeAdmin({}).db.workspaceOf('user-1'), null);
});

Deno.test('open: the database reasons become refusals; an unknown error is thrown, never a reason', async () => {
  const open = (error: Result['error']) => fakeAdmin({ billing_cancel_open: { error } }).db.open(WS, 'user-1');
  assertEquals(await open({ code: '42501', message: 'x' }), { state: 'refused', reason: 'forbidden' });
  assertEquals(await open({ code: '55000', message: 'cancel_disabled' }), { state: 'refused', reason: 'cancel_disabled' });
  for (const error of [{ code: '55000', message: 'internal detail' }, { code: 'P0002', message: 'no billing row' }]) {
    let message = '';
    try { await open(error); } catch (e) { message = (e as Error).message; }
    assertEquals(message, `billing_cancel_open: ${error.code}`);
  }
});

Deno.test('savedEnd: nothing until the end is saved; the date only while paid time is left', async () => {
  const end = (requests: unknown[], billing: Record<string, unknown>) => fakeAdmin({ billing_cancel_requests: { data: requests }, workspace_billing: { data: [billing] } }).db.savedEnd(WS, 'sub_1');
  const plan = { status: 'cancelled', tier_code: 'solo', current_period_end: END };
  assertEquals(await end([], plan), undefined);
  assertEquals(await end([{ id: 'r' }], plan), { periodEnd: END });
  assertEquals(await end([{ id: 'r' }], { ...plan, tier_code: 'free' }), { periodEnd: null });
  assertEquals(await end([{ id: 'r' }], { ...plan, current_period_end: '2026-12-01T00:00:00Z' }), { periodEnd: null });
  for (const status of ['trialing', 'lapsed', 'comped']) assertEquals(await end([{ id: 'r' }], { ...plan, status }), { periodEnd: null });
});

Deno.test('razorpay client: invoices are asked for by subscription; anything but a list is a failed read', async () => {
  let url = '';
  const client = (body: unknown, status = 200) => createRazorpayApi('rzp_test_id', 'shh', (u) => { url = String(u); return Promise.resolve(new Response(JSON.stringify(body), { status })); });
  assertEquals(await client({ items: [] }).getSubscriptionInvoices('sub_1&x=1'), []);
  assertEquals(url, 'https://api.razorpay.com/v1/invoices?subscription_id=sub_1%26x%3D1&count=100');
  for (const c of [client({}), client({}, 500)]) {
    let message = '';
    try { await c.getSubscriptionInvoices('sub_1'); } catch (e) { message = (e as Error).message; }
    assert(message.startsWith('razorpay invoices call failed ('));
  }
});
