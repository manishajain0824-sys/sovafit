'use server';

import { type ActionFailure, fail } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

const TIERS: readonly string[] = ['solo', 'pro', 'studio'];
const INTERVALS: readonly string[] = ['monthly', 'yearly'];
const short = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 100;

export type StartCheckoutOutcome = { ok: true; subscriptionId: string; keyId: string } | ActionFailure;

/**
 * Starts a Razorpay Subscription for the signed-in coach's workspace. Runs on the server and calls the billing-checkout
 * function from here (never from the browser): the workspace comes from the session, the plan and price from the
 * database. The coach's plan only changes later, when Razorpay's webhook confirms the payment.
 */
export async function startCheckout(input: { tier: string; interval: string }): Promise<StartCheckoutOutcome> {
  const { workspaceId } = await requireCoach();
  if (!TIERS.includes(input.tier) || !INTERVALS.includes(input.interval)) return fail('request_invalid', 'action:subscription.startCheckout');

  const supabase = await createServerSupabase();
  const invoked = await supabase.functions.invoke<unknown>('billing-checkout', { body: { workspaceId, tier: input.tier, interval: input.interval } });
  if (invoked.error) {
    // A refusal carries its reason in the body ({ error: 'too_many_attempts' | 'billing_disabled' | ... }).
    const context = (invoked.error as { context?: unknown }).context;
    let reason: string | null = null;
    if (context instanceof globalThis.Response) {
      try {
        const body = (await context.json()) as { error?: unknown };
        reason = typeof body.error === 'string' ? body.error : null;
      } catch {
        reason = null;
      }
    }
    const where = 'action:subscription.startCheckout';
    if (reason === 'too_many_attempts') return fail('checkout_busy', where);
    if (reason === 'already_subscribed' || reason === 'subscription_pending') return fail('checkout_pending', where);
    if (context instanceof globalThis.Response && context.status === 403) return fail('checkout_not_allowed', where);
    if (reason !== null && context instanceof globalThis.Response && context.status === 409) return fail('checkout_unavailable', where);
    return fail('checkout_failed', 'action:subscription.startCheckout');
  }
  const data = invoked.data as { subscriptionId?: unknown; keyId?: unknown } | null;
  if (!short(data?.subscriptionId) || !short(data?.keyId)) return fail('checkout_failed', 'action:subscription.startCheckout');
  return { ok: true, subscriptionId: data.subscriptionId, keyId: data.keyId };
}
