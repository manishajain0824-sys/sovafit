import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokes: { name: string; body: Record<string, unknown> }[] = [];
let result: { data?: unknown; error?: { context?: unknown } | null } = {};
const supabase = {
  functions: {
    invoke: (name: string, opts: { body: Record<string, unknown> }) => {
      invokes.push({ name, body: opts.body });
      return Promise.resolve({ data: result.data ?? null, error: result.error ?? null });
    },
  },
};
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: '00000000-0000-4000-8000-000000000001' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(supabase) }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));

import { startCheckout } from './actions';

beforeEach(() => {
  invokes.length = 0;
  result = {};
});

describe('startCheckout', () => {
  it('sends the session workspace (never one from the browser) and returns the subscription for Checkout', async () => {
    result = { data: { subscriptionId: 'sub_1', keyId: 'rzp_test_x' } };
    const out = await startCheckout({ tier: 'pro', interval: 'yearly', workspaceId: 'someone-else' } as never);
    expect(out).toEqual({ ok: true, subscriptionId: 'sub_1', keyId: 'rzp_test_x' });
    expect(invokes).toEqual([{ name: 'billing-checkout', body: { workspaceId: '00000000-0000-4000-8000-000000000001', tier: 'pro', interval: 'yearly' } }]);
  });
  it('refuses a tier or interval it does not know, without calling the function', async () => {
    expect(await startCheckout({ tier: 'free', interval: 'monthly' })).toEqual({ ok: false, code: 'request_invalid' });
    expect(await startCheckout({ tier: 'solo', interval: 'weekly' })).toEqual({ ok: false, code: 'request_invalid' });
    expect(invokes).toHaveLength(0);
  });
  it('maps the function refusals to their messages', async () => {
    const refusal = (status: number, error: string) => ({ context: new Response(JSON.stringify({ error }), { status }) });
    result = { error: refusal(409, 'too_many_attempts') };
    expect(await startCheckout({ tier: 'solo', interval: 'monthly' })).toEqual({ ok: false, code: 'checkout_busy' });
    result = { error: refusal(409, 'billing_disabled') };
    expect(await startCheckout({ tier: 'solo', interval: 'monthly' })).toEqual({ ok: false, code: 'checkout_unavailable' });
    result = { error: refusal(409, 'subscription_pending') };
    expect(await startCheckout({ tier: 'solo', interval: 'monthly' })).toEqual({ ok: false, code: 'checkout_pending' });
    result = { error: refusal(409, 'already_subscribed') };
    expect(await startCheckout({ tier: 'solo', interval: 'monthly' })).toEqual({ ok: false, code: 'checkout_pending' });
    result = { error: refusal(403, 'forbidden') };
    expect(await startCheckout({ tier: 'solo', interval: 'monthly' })).toEqual({ ok: false, code: 'checkout_not_allowed' });
    result = { error: refusal(502, 'checkout_failed') };
    expect(await startCheckout({ tier: 'solo', interval: 'monthly' })).toEqual({ ok: false, code: 'checkout_failed' });
    result = { error: {} };
    expect(await startCheckout({ tier: 'solo', interval: 'monthly' })).toEqual({ ok: false, code: 'checkout_failed' });
  });
  it('a malformed answer is a failure, not a half-open Checkout', async () => {
    result = { data: { subscriptionId: '', keyId: 'k' } };
    expect(await startCheckout({ tier: 'solo', interval: 'monthly' })).toEqual({ ok: false, code: 'checkout_failed' });
  });
});
