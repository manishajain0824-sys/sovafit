import { assert, assertEquals } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHandler } from './index.ts';
import { createRazorpayApi, RazorpayNotFound, readSubscription, type RzpSubscription } from '../_shared/razorpay.ts';

type Read = string | Error; // a subscription status, or a failed read
const GONE = () => new RazorpayNotFound('razorpay subscriptions call failed (400)');
const UNTIL = '2026-12-26T11:00:00+00:00';
interface Options {
  user?: boolean; owner?: string; ownerSays?: string; fresh?: boolean; target?: string; planId?: string | null; reads?: Read[]; plan?: string | Error; noApi?: boolean;
  processFails?: boolean; saveFails?: string; until?: string | null; alreadySaved?: boolean; answersAs?: string;
}

function setup(o: Options = {}) {
  const calls: string[] = [];
  const saved: Record<string, unknown>[] = [];
  const failed: string[] = [];
  const reads = [...(o.reads ?? ['active'])];
  let ended = o.alreadySaved ?? false;
  const caller = {
    auth: { getUser: () => Promise.resolve(o.user === false ? { data: { user: null }, error: { message: 'bad' } } : { data: { user: { id: 'admin-1' } }, error: null }) },
    rpc: (name: string) => (calls.push(name), Promise.resolve({ data: o.owner ? null : (o.fresh ?? true), error: o.owner ? { code: o.owner, message: o.ownerSays ?? 'x' } : null })),
  } as unknown as SupabaseClient;
  const admin = {
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push(`${name}:${args.p_admin}`);
      if (name === 'billing_check_target') return Promise.resolve(o.target ? { data: null, error: { code: o.target } } : { data: { workspace_id: 'w', plan_id: o.planId === undefined ? 'plan_1' : o.planId }, error: null });
      saved.push(args);
      return Promise.resolve(o.saveFails ? { data: null, error: { code: o.saveFails } } : { data: { delete_allowed_until: o.until ?? null }, error: null });
    },
  } as unknown as SupabaseClient;
  const handler = createHandler({
    supabaseAdmin: admin, createCallerClient: () => caller, keyProblem: o.noApi ? 'a live key is refused outside production' : null,
    api: o.noApi ? null : {
      getSubscription: (id): Promise<RzpSubscription> => {
        const r = reads.length > 1 ? reads.shift()! : reads[0]!;
        calls.push(`read ${id}`);
        return r instanceof Error ? Promise.reject(r) : Promise.resolve({ id: o.answersAs ?? id, status: r });
      },
      getPlan: (id) => (calls.push(`plan ${id}`), o.plan instanceof Error ? Promise.reject(o.plan) : Promise.resolve({ id: o.plan ?? id })),
    },
    store: {
      storeEvent: (e) => (calls.push(`event ${e.id} ${e.type}`), Promise.resolve('new' as const)),
      markFailed: (id) => (failed.push(id), Promise.resolve()),
      endSaved: () => Promise.resolve(ended),
    },
    process: () => {
      if (o.processFails) return Promise.reject(new Error('db down'));
      ended = true;
      return Promise.resolve();
    },
    now: () => new Date('2026-12-26T10:00:00Z'),
  });
  const call = (body: unknown = { subscriptionId: 'sub_1' }, init: RequestInit = {}) =>
    handler(new Request('https://x.test/', { method: 'POST', headers: { Authorization: 'Bearer jwt' }, body: JSON.stringify(body), ...init }));
  return { call, calls, saved, failed };
}

Deno.test('only a signed-in owner admin with two-step: everyone else is refused before anything is read', async () => {
  for (const [o, init, status] of [[{}, { headers: {} }, 401], [{ user: false }, {}, 401], [{ owner: '42501' }, {}, 403], [{ owner: 'XX000' }, {}, 403], [{ fresh: false }, {}, 403], [{ owner: '42501', ownerSays: 'admin: fresh code needed' }, {}, 428], [{ target: '42501' }, {}, 403]] as [Options, RequestInit, number][]) {
    const t = setup(o);
    assertEquals((await t.call(undefined, init)).status, status);
    assertEquals([t.calls.some((c) => c.startsWith('read')), t.saved], [false, []]);
  }
  assertEquals((await setup().call(undefined, { method: 'GET', body: undefined })).status, 405);
});

Deno.test('a bad id, or a subscription that is not ours: Razorpay is never asked', async () => {
  for (const [body, o, status] of [[{}, {}, 400], [{ subscriptionId: 'sub_1/cancel' }, {}, 400], [{ subscriptionId: 7 }, {}, 400], [{ subscriptionId: 'sub_1' }, { target: 'P0002' }, 404], [{ subscriptionId: 'sub_1' }, { target: 'XX000' }, 500]] as [unknown, Options, number][]) {
    const t = setup(o);
    assertEquals((await t.call(body)).status, status);
    assertEquals([t.calls.some((c) => c.startsWith('read')), t.saved], [false, []]);
  }
});

Deno.test('ended: saved through a stored event, and only then called saved', async () => {
  for (const [status, type] of [['cancelled', 'cancelled'], ['expired', 'cancelled'], ['completed', 'completed']]) {
    const t = setup({ reads: [status!] });
    assertEquals(await (await t.call()).json(), { answer: 'ended', status, saved: true, deleteAllowedUntil: null });
    assert(t.calls.includes(`event check_sub_1_${status}_1798279200 subscription.${type}`));
    assertEquals(t.saved, [{ p_admin: 'admin-1', p_subscription_id: 'sub_1', p_answer: 'ended', p_status: status, p_plan_id: null }]);
  }
  const late = setup({ reads: ['cancelled'], processFails: true });
  assertEquals((await (await late.call()).json()).saved, false);
  assertEquals(late.failed, ['check_sub_1_cancelled_1798279200']);
  const known = setup({ reads: ['cancelled'], alreadySaved: true });
  assertEquals((await (await known.call()).json()).saved, true);
  assert(!known.calls.some((c) => c.startsWith('event')));
});

Deno.test('still there, unknown status, another subscription or a failed read: nothing is applied and nothing is proven', async () => {
  for (const [o, answer, status] of [
    ...['created', 'authenticated', 'active', 'pending', 'halted', 'paused'].map((s) => [{ reads: [s] }, 'there', s]),
    [{ reads: ['a_new_status'] }, 'unreadable', 'a_new_status'], [{ reads: ['cancelled'], answersAs: 'sub_other' }, 'unreadable', null],
    [{ reads: [new Error('razorpay subscriptions call failed (400)')] }, 'unreadable', null], [{ noApi: true }, 'unreadable', null],
  ] as [Options, string, string | null][]) {
    const t = setup(o);
    assertEquals(await (await t.call()).json(), { answer, status, saved: false, deleteAllowedUntil: null });
    assertEquals([t.saved[0]!.p_plan_id, t.calls.some((c) => c.startsWith('event') || c.startsWith('plan'))], [null, false]);
  }
});

Deno.test('not found, and the same key reads the plan of this subscription in between: the plan goes along as the proof', async () => {
  const t = setup({ reads: [GONE()], until: UNTIL });
  assertEquals(await (await t.call()).json(), { answer: 'not_found', status: null, saved: false, deleteAllowedUntil: UNTIL });
  assertEquals(t.calls.filter((c) => /^(read|plan)/.test(c)), ['read sub_1', 'plan plan_1', 'read sub_1']);
  assertEquals([t.saved[0]!.p_answer, t.saved[0]!.p_plan_id], ['not_found', 'plan_1']);
});

Deno.test('not found with a key that may be the wrong one: no proof goes along', async () => {
  // No plan saved; the plan is not found either (a test id asked with a live key, another account); it can't be read; another plan.
  for (const o of [{ planId: null }, { plan: GONE() }, { plan: new Error('razorpay plans call failed (500)') }, { plan: 'plan_other' }] as Options[]) {
    const t = setup({ reads: [GONE()], ...o });
    assertEquals((await (await t.call()).json()).answer, 'not_found');
    assertEquals(t.saved[0]!.p_plan_id, null);
  }
});

Deno.test('not found first, then something else: the second answer counts', async () => {
  assertEquals((await (await setup({ reads: [GONE(), 'active'] }).call()).json()).answer, 'there');
  assertEquals((await (await setup({ reads: [GONE(), new Error('timeout')] }).call()).json()).answer, 'unreadable');
});

Deno.test('the answer can not be saved: 500, never an answer that looks saved', async () => {
  assertEquals((await setup({ reads: [GONE()], saveFails: 'XX000' }).call()).status, 500);
});

Deno.test('"not found" is only Razorpay\'s own 400 answer for an unknown id; the message never has the body', async () => {
  const body = (code: string, description: string) => JSON.stringify({ error: { code, description } });
  const ask = (status: number, text: string) =>
    readSubscription(createRazorpayApi('rzp_test_x', 's', () => Promise.resolve(new Response(text, { status }))), 'sub_1', null).then((r) => r.answer);
  assertEquals(await ask(400, body('BAD_REQUEST_ERROR', 'The id provided does not exist')), 'not_found');
  for (const [status, text] of [[404, body('BAD_REQUEST_ERROR', 'The id provided does not exist')], [401, body('BAD_REQUEST_ERROR', 'Authentication failed')],
    [400, body('BAD_REQUEST_ERROR', 'The plan of a@b.c does not exist')], [400, body('SERVER_ERROR', 'The id provided does not exist')], [400, 'not json'], [400, 'null'],
    [500, body('BAD_REQUEST_ERROR', 'The id provided does not exist')], [429, '']] as [number, string][]) {
    assertEquals(await ask(status, text), 'unreadable');
  }
  const err = await createRazorpayApi('rzp_test_x', 's', () => Promise.resolve(new Response(body('BAD_REQUEST_ERROR', 'secret a@b.c'), { status: 400 }))).getSubscription('sub_1').catch((e) => e);
  assertEquals(err.message, 'razorpay subscriptions call failed (400)');
});
