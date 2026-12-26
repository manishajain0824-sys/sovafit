'use server';

import { type ActionFailure, fail } from '@/lib/action-result';
import type { ErrorCode } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { loadBilling } from '@/lib/billing-read';
import { createServerSupabase } from '@/lib/supabase/server';

const TIERS: readonly string[] = ['solo', 'pro', 'studio'];
const INTERVALS: readonly string[] = ['monthly', 'yearly'];
/** A cancellation asked for this recently belongs to the press whose answer was lost. */
const JUST_NOW = 10 * 60_000;
const short = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 100;

/** What the coach agreed to on the page. Only compared with the database, never trusted as the price. */
export type CheckoutConsent = { version: string; amountMinor: number; currency: string; firstPaymentAt: string | null };
const validConsent = (c: CheckoutConsent) => short(c.version) && Number.isInteger(c.amountMinor) && c.amountMinor > 0 && short(c.currency)
  && (c.firstPaymentAt === null || (short(c.firstPaymentAt) && !Number.isNaN(Date.parse(c.firstPaymentAt))));

/** The function's refusals (409) that have their own message; any other one says paid plans can't be bought just now. */
const REFUSALS: Record<string, ErrorCode> = {
  too_many_attempts: 'checkout_busy',
  already_subscribed: 'checkout_pending',
  subscription_pending: 'checkout_pending',
  country_not_supported: 'checkout_country',
  price_changed: 'checkout_changed',
  first_payment_changed: 'checkout_first_payment',
  consent_changed: 'checkout_changed',
  consent_required: 'checkout_changed',
  old_checkout_not_ended: 'checkout_last_try_open',
  checkout_changed: 'checkout_last_try_open',
  old_plan_not_ended: 'checkout_old_plan',
};

export type StartCheckoutOutcome = { ok: true; subscriptionId: string; keyId: string }
  /** With `checkout_first_payment`: when the first payment really is (null: today), so the coach is asked again with it. */
  | (ActionFailure & { firstPaymentAt?: string | null });

/**
 * Starts a Razorpay Subscription for the signed-in coach's workspace. Runs on the server and calls the billing-checkout
 * function from here (never from the browser): the workspace comes from the session, the plan and price from the
 * database. The words and price the coach agreed to go along, to be compared and saved. The coach's plan only changes later, when Razorpay's webhook confirms the payment.
 */
export async function startCheckout(input: { tier: string; interval: string; consent?: CheckoutConsent }): Promise<StartCheckoutOutcome> {
  const { workspaceId } = await requireCoach();
  const { consent } = input;
  if (!TIERS.includes(input.tier) || !INTERVALS.includes(input.interval) || (consent && !validConsent(consent))) return fail('request_invalid', 'action:subscription.startCheckout');

  const supabase = await createServerSupabase();
  const invoked = await supabase.functions.invoke<unknown>('billing-checkout', {
    body: { workspaceId, tier: input.tier, interval: input.interval,
      ...(consent ? { consent: { version: consent.version, amountMinor: consent.amountMinor, currency: consent.currency, firstPaymentAt: consent.firstPaymentAt } } : {}) },
  });
  if (invoked.error) {
    // A refusal carries its reason in the body ({ error: 'too_many_attempts' | 'billing_disabled' | ... }).
    const context = (invoked.error as { context?: unknown }).context;
    let reason: string | null = null;
    let firstPaymentAt: string | null = null;
    if (context instanceof globalThis.Response) {
      try {
        const body = (await context.json()) as { error?: unknown; firstPaymentAt?: unknown };
        firstPaymentAt = short(body.firstPaymentAt) && !Number.isNaN(Date.parse(body.firstPaymentAt)) ? body.firstPaymentAt : null;
        reason = typeof body.error === 'string' ? body.error : null;
      } catch {
        reason = null;
      }
    }
    const where = 'action:subscription.startCheckout';
    const known = reason === null ? undefined : REFUSALS[reason];
    if (known === 'checkout_first_payment') return { ...fail(known, where), firstPaymentAt };
    if (known) return fail(known, where);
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

/** What a lost answer turned out to be. `nothing`: no cancellation was saved, so the plan is as it was. `unknown`: not readable. */
export type CheckPlanOutcome = { state: 'stopped' | 'changed' | 'waiting' | 'nothing' | 'unknown' };

/** After a cancel without an answer: reads the plan again. Asks Razorpay nothing and changes nothing. */
export async function checkPlan(): Promise<CheckPlanOutcome> {
  const { workspaceId } = await requireCoach();
  const p = (await loadBilling(await createServerSupabase(), workspaceId))?.payments;
  if (!p) return { state: 'unknown' };
  if (p.cancelRequest === 'open' || p.cancelRequest === 'unconfirmed') return { state: 'waiting' };
  if (!p.mayStillCharge) return { state: 'stopped' };
  // One is cancelled and another may still charge. An older cancellation says nothing about this press.
  const recent = p.cancelRequest === 'confirmed' && p.cancelledOn !== null && Date.now() - Date.parse(p.cancelledOn) < JUST_NOW;
  return { state: recent ? 'changed' : 'nothing' };
}
