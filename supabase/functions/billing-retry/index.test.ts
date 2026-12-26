import { assertEquals } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';
import { backoffMs, createHandler } from './index.ts';

type Row = { razorpay_event_id: string; event_type: string; payload: unknown; received_at: string; attempts: number };

function setup(rows: Row[], opts: { claimError?: boolean; failIds?: string[] } = {}) {
  const calls = { process: [] as unknown[][], failed: [] as unknown[][], rpc: [] as unknown[][] };
  const admin = {
    rpc: (fn: string, args: unknown) => {
      calls.rpc.push([fn, args]);
      return Promise.resolve(opts.claimError ? { data: null, error: { message: 'boom' } } : { data: rows, error: null });
    },
  } as unknown as SupabaseClient;
  const now = new Date('2026-12-20T10:00:00Z');
  const handler = createHandler({
    supabaseAdmin: admin,
    cronSecret: 's3cret',
    now: () => now,
    process: (id, type, payload, createdAt) => {
      calls.process.push([id, type, payload, createdAt]);
      return opts.failIds?.includes(id) ? Promise.reject(new Error('razorpay down')) : Promise.resolve();
    },
    markFailed: (id, error, retryAt) => {
      calls.failed.push([id, error, retryAt.toISOString()]);
      return Promise.resolve();
    },
  });
  const post = (secret: string | null, method = 'POST') =>
    handler(new Request('http://x/', { method, headers: secret === null ? {} : { 'x-billing-secret': secret } }));
  return { calls, post };
}

const row = (id: string, attempts = 0): Row => ({
  razorpay_event_id: id,
  event_type: 'subscription.charged',
  payload: { event: 'subscription.charged', created_at: 1797760800, payload: { subscription: { entity: { id: 'sub_1' } } } },
  received_at: '2026-12-20T09:00:00Z',
  attempts,
});

Deno.test('refuses without the right secret, or with none configured', async () => {
  const { post, calls } = setup([row('e1')]);
  assertEquals((await post(null)).status, 401);
  assertEquals((await post('nope')).status, 401);
  assertEquals(calls.rpc.length, 0);
  const none = createHandler({ supabaseAdmin: {} as SupabaseClient, cronSecret: '', process: () => Promise.resolve(), markFailed: () => Promise.resolve() });
  assertEquals((await none(new Request('http://x/', { method: 'POST', headers: { 'x-billing-secret': '' } }))).status, 401);
});

Deno.test('only POST', async () => {
  assertEquals((await setup([]).post('s3cret', 'GET')).status, 405);
});

Deno.test('processes each claimed event from its stored body', async () => {
  const { post, calls } = setup([row('e1'), row('e2')]);
  const res = await post('s3cret');
  assertEquals(await res.json(), { claimed: 2, failed: 0 });
  assertEquals(calls.process.length, 2);
  assertEquals(calls.process[0]![0], 'e1');
  assertEquals((calls.process[0]![2] as { subscription: unknown }).subscription !== undefined, true);
  assertEquals(calls.process[0]![3], '2026-12-20T10:00:00.000Z');
  assertEquals(calls.failed.length, 0);
});

Deno.test('a failure backs off from the attempt number, and the others still run', async () => {
  const { post, calls } = setup([row('e1', 2), row('e2')], { failIds: ['e1'] });
  const res = await post('s3cret');
  assertEquals(await res.json(), { claimed: 2, failed: 1 });
  assertEquals(calls.process.length, 2);
  assertEquals(calls.failed, [['e1', 'razorpay down', '2026-12-20T10:10:00.000Z']]);
});

Deno.test('nothing due (or billing off): 200 and no work', async () => {
  assertEquals(await (await setup([]).post('s3cret')).json(), { claimed: 0, failed: 0 });
});

Deno.test('a database error on claim is a 500 for cron to see', async () => {
  assertEquals((await setup([], { claimError: true }).post('s3cret')).status, 500);
});

Deno.test('backoff doubles from 5 minutes and stops at 6 hours', () => {
  assertEquals([0, 1, 2, 3].map(backoffMs), [300000, 600000, 1200000, 2400000]);
  assertEquals(backoffMs(9), 6 * 60 * 60 * 1000);
});

// Daily reconcile -------------------------------------------------------------------------------------------------------
function reconcileSetup(workspaces: { workspace_id?: string; subscription_id: string; status: string; current_period_end: string | null }[], subs: Record<string, { status: string; current_end?: number }>, opts: { stored?: 'new' | 'processed' | 'unprocessed'; processFails?: boolean } = {}) {
  const calls = { process: [] as unknown[][], stored: [] as unknown[][], ignored: [] as unknown[][], rpc: [] as string[], failed: [] as unknown[][] };
  const admin = {
    rpc: (fn: string) => {
      calls.rpc.push(fn);
      return Promise.resolve({ data: workspaces.map((w) => ({ workspace_id: 'w', ...w })), error: null });
    },
  } as unknown as SupabaseClient;
  const handler = createHandler({
    supabaseAdmin: admin,
    cronSecret: 's3cret',
    now: () => new Date('2026-12-21T04:47:00Z'),
    process: (id, type, payload) => {
      calls.process.push([id, type, payload]);
      return opts.processFails ? Promise.reject(new Error('apply failed')) : Promise.resolve();
    },
    markFailed: (id, error) => {
      calls.failed.push([id, error]);
      return Promise.resolve();
    },
    reconcile: {
      getSubscription: (id) => (subs[id] ? Promise.resolve({ id, ...subs[id] }) : Promise.reject(new Error('razorpay down'))),
      storeEvent: (e) => {
        calls.stored.push([e.id, e.type]);
        return Promise.resolve(opts.stored ?? 'new');
      },
      markIgnored: (id, flag, ws) => {
        calls.ignored.push([id, flag, ws]);
        return Promise.resolve();
      },
    },
  });
  const post = () => handler(new Request('http://x/', { method: 'POST', headers: { 'x-billing-secret': 's3cret' }, body: JSON.stringify({ task: 'reconcile' }) }));
  return { calls, post };
}

Deno.test('reconcile: a subscription Razorpay has halted is processed as the halted event', async () => {
  const { calls, post } = reconcileSetup([{ subscription_id: 'sub_1', status: 'active', current_period_end: '2026-12-10T00:00:00Z' }], { sub_1: { status: 'halted' } });
  assertEquals(await (await post()).json(), { checked: 1, applied: 1, flagged: 0, failed: 0 });
  assertEquals(calls.rpc, ['claim_billing_reconcile']);
  assertEquals(calls.process[0]!.slice(0, 2), ['reconcile_sub_1_halted_2026-12-21', 'subscription.halted']);
});

Deno.test('reconcile: Razorpay charged again but we never heard: flagged for the admin, nothing applied', async () => {
  const { calls, post } = reconcileSetup([{ subscription_id: 'sub_2', status: 'active', current_period_end: '2026-12-10T00:00:00Z' }], { sub_2: { status: 'active', current_end: Date.parse('2027-01-10T00:00:00Z') / 1000 } });
  assertEquals(await (await post()).json(), { checked: 1, applied: 0, flagged: 1, failed: 0 });
  assertEquals(calls.ignored[0], ['reconcile_sub_2_period_behind_2026-12-21', 'reconcile_period_behind', 'w']);
  assertEquals(calls.process.length, 0);
});

Deno.test('reconcile: an active, up-to-date subscription is left alone', async () => {
  const { calls, post } = reconcileSetup([{ subscription_id: 'sub_3', status: 'active', current_period_end: '2026-12-10T00:00:00Z' }], { sub_3: { status: 'active', current_end: Date.parse('2026-12-10T00:00:00Z') / 1000 } });
  assertEquals(await (await post()).json(), { checked: 1, applied: 0, flagged: 0, failed: 0 });
  assertEquals([calls.process.length, calls.stored.length], [0, 0]);
});

Deno.test('reconcile: refused without the secret, and not configured is 501', async () => {
  const none = createHandler({ supabaseAdmin: {} as SupabaseClient, cronSecret: 's3cret', process: () => Promise.resolve(), markFailed: () => Promise.resolve() });
  const body = JSON.stringify({ task: 'reconcile' });
  assertEquals((await none(new Request('http://x/', { method: 'POST', body }))).status, 401);
  assertEquals((await none(new Request('http://x/', { method: 'POST', headers: { 'x-billing-secret': 's3cret' }, body }))).status, 501);
});

Deno.test('reconcile: an end-state event that already finished is not applied again', async () => {
  const { calls, post } = reconcileSetup([{ subscription_id: 'sub_1', status: 'active', current_period_end: '2026-12-10T00:00:00Z' }], { sub_1: { status: 'cancelled' } }, { stored: 'processed' });
  assertEquals(await (await post()).json(), { checked: 1, applied: 0, flagged: 0, failed: 0 });
  assertEquals(calls.process.length, 0);
});

Deno.test('reconcile: a failing apply is recorded for the retry job, and one failing lookup does not stop the others', async () => {
  const bad = reconcileSetup([{ subscription_id: 'sub_1', status: 'active', current_period_end: '2026-12-10T00:00:00Z' }], { sub_1: { status: 'halted' } }, { processFails: true });
  assertEquals(await (await bad.post()).json(), { checked: 1, applied: 0, flagged: 0, failed: 1 });
  assertEquals(bad.calls.failed[0], ['reconcile_sub_1_halted_2026-12-21', 'apply failed']);
  const mixed = reconcileSetup(
    [{ subscription_id: 'sub_x', status: 'active', current_period_end: null }, { subscription_id: 'sub_1', status: 'active', current_period_end: '2026-12-10T00:00:00Z' }],
    { sub_1: { status: 'completed' } },
  );
  assertEquals(await (await mixed.post()).json(), { checked: 2, applied: 1, flagged: 0, failed: 1 });
});
