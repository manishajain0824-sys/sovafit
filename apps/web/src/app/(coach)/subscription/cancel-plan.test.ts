import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoked: unknown[][] = [];
let result: { data?: unknown; error?: unknown } = {};
let mayStillCharge: boolean | null = false;
const loadBilling = vi.hoisted(() => vi.fn<(supabase: unknown, workspaceId: string) => Promise<unknown>>());
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws-of-the-session' }) }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () => Promise.resolve({ functions: { invoke: (...args: unknown[]) => {
    invoked.push(args);
    return Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
  } } }),
}));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));
vi.mock('@/lib/billing-read', () => ({ loadBilling }));

import { cancelPlan, checkPlan } from './actions';

const refusal = (status: number, body: string) => ({ error: { context: new Response(body, { status }) } });

beforeEach(() => {
  invoked.length = 0;
  loadBilling.mockReset().mockImplementation(() => Promise.resolve(mayStillCharge === null ? null : { payments: { mayStillCharge } }));
  result = {};
  mayStillCharge = false;
});

describe('cancelPlan', () => {
  it('passes nothing on from the browser, and reads the signed-in workspace again', async () => {
    result = { data: { state: 'cancelled', periodEnd: null } };
    const args = [{ workspaceId: 'someone-else', subscriptionId: 'sub_x' }] as unknown as [];
    expect(await cancelPlan(...args)).toEqual({ state: 'stopped' });
    expect(invoked).toEqual([['billing-cancel']]);
    expect(loadBilling.mock.calls[0]?.[1]).toBe('ws-of-the-session');
  });
  it('one is cancelled but another may still charge, or that can’t be read: never "stopped"', async () => {
    result = { data: { state: 'cancelled', periodEnd: null } };
    for (const v of [true, null]) {
      mayStillCharge = v;
      expect(await cancelPlan()).toEqual({ state: 'changed' });
    }
  });
  it.each(['saving', 'unconfirmed'])('%s is waiting', async (state) => {
    result = { data: { state } };
    expect(await cancelPlan()).toEqual({ state: 'waiting' });
  });
  it.each([
    [409, '{"error":"nothing_to_cancel"}', 'changed'],
    [409, '{"error":"cancel_disabled"}', 'failed'],
    [409, '{"error":"too_many_attempts"}', 'failed'],
    [403, '{"error":"forbidden"}', 'failed'],
    [500, '{"error":"retry"}', 'failed'],
    // Not the function's own answer: it may have asked Razorpay before it broke.
    [500, '{"error":"internal"}', 'unknown'],
    [504, '<html>', 'unknown'],
  ])('%i %s → %s', async (status, body, state) => {
    result = refusal(status, body);
    expect(await cancelPlan()).toEqual({ state });
  });
  it('no answer, or one it doesn’t know, is unknown', async () => {
    result = { error: {} };
    expect(await cancelPlan()).toEqual({ state: 'unknown' });
    result = { data: { state: 'something' } };
    expect(await cancelPlan()).toEqual({ state: 'unknown' });
  });
});

describe('checkPlan', () => {
  const reads = (payments: object | null) => loadBilling.mockResolvedValue({ payments });
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  it('reads the signed-in workspace and asks nobody anything', async () => {
    reads({ cancelRequest: 'none', mayStillCharge: true, cancelledOn: null });
    expect(await checkPlan()).toEqual({ state: 'nothing' });
    expect(loadBilling.mock.calls[0]?.[1]).toBe('ws-of-the-session');
    expect(invoked).toEqual([]);
  });
  it.each([
    [{ cancelRequest: 'open', mayStillCharge: true, cancelledOn: null }, 'waiting'],
    [{ cancelRequest: 'unconfirmed', mayStillCharge: true, cancelledOn: null }, 'waiting'],
    [{ cancelRequest: 'confirmed', mayStillCharge: false, cancelledOn: ago(0) }, 'stopped'],
    // Another subscription is left: this press ended one, or it is the page's old news.
    [{ cancelRequest: 'confirmed', mayStillCharge: true, cancelledOn: ago(1) }, 'changed'],
    [{ cancelRequest: 'confirmed', mayStillCharge: true, cancelledOn: ago(60) }, 'nothing'],
    [{ cancelRequest: 'failed', mayStillCharge: true, cancelledOn: null }, 'nothing'],
    [null, 'unknown'],
  ])('%j → %s', async (payments, state) => {
    reads(payments);
    expect(await checkPlan()).toEqual({ state });
  });
  it('the plan can’t be read: unknown', async () => {
    loadBilling.mockResolvedValue(null);
    expect(await checkPlan()).toEqual({ state: 'unknown' });
  });
});
