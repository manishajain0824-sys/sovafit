'use server';

import { type ActionFailure, fail } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { loadBilling } from '@/lib/billing-read';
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

export type CancelPlanOutcome = {
  /** `stopped`: saved, and nothing may charge any more. `changed`: look at the page again. `waiting`: no proof yet, checked daily.
   *  `failed`: nothing was asked of Razorpay. `unknown`: the answer was lost, so it may or may not have been asked. */
  state: 'stopped' | 'changed' | 'waiting' | 'failed' | 'unknown';
};

/**
 * "Cancel plan" and "Stop the payments": asks Razorpay, through the billing-cancel function, to end one subscription of the
 * signed-in owner's workspace. Takes nothing from the browser: the function finds the workspace and the subscription. Then
 * reads what may still charge again, because another subscription can be left.
 */
export async function cancelPlan(): Promise<CancelPlanOutcome> {
  const { workspaceId } = await requireCoach();
  const where = 'action:subscription.cancelPlan';
  const supabase = await createServerSupabase();
  const invoked = await supabase.functions.invoke<unknown>('billing-cancel');
  if (invoked.error) {
    const context = (invoked.error as { context?: unknown }).context;
    if (context instanceof globalThis.Response) {
      const reason = await context.json().then((b: { error?: unknown } | null) => b?.error, () => null);
      if (reason === 'nothing_to_cancel' || reason === 'comped') return { state: 'changed' };
      // The function's own refusals come before it asks Razorpay anything. Any other error (a timeout, a crash) proves nothing.
      if (reason === 'retry' || [401, 403, 409].includes(context.status)) {
        fail('plan_cancel_failed', where);
        return { state: 'failed' };
      }
    }
    fail('plan_cancel_failed', where);
    return { state: 'unknown' };
  }
  const state = (invoked.data as { state?: unknown } | null)?.state;
  if (state === 'saving' || state === 'unconfirmed') return { state: 'waiting' };
  if (state !== 'cancelled') return { state: 'unknown' };
  const billing = await loadBilling(supabase, workspaceId);
  return { state: billing?.payments?.mayStillCharge === false ? 'stopped' : 'changed' };
}
