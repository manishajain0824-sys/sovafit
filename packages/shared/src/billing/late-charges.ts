// Money that arrives around a cancel, and which refund ends a plan. Pure: private.billing_charge_timing and
// private.billing_refund_verdict (20261224234000_billing_late_charges.sql) mirror these, and billing_apply uses them.
// The rule throughout: when a fact is missing, nothing changes and the event is flagged for a person.
import { instantMs } from '../awards/ladder';
import type { BillingSnapshot } from './transitions';

const ms = (iso: string | null | undefined): number | null => {
  const n = iso ? instantMs(iso) : Number.NaN;
  return Number.isNaN(n) ? null : n;
};

/** Was a charge on a cancelled subscription paid before the cancel (it counts), after it (refund due), or unknown? */
export type ChargeTiming = 'before' | 'after' | 'unknown';

export type ChargeTimingInput = {
  /** The invoice's own paid time; the only proof that a charge came BEFORE the cancel. */
  invoicePaidAt: string | null;
  /** When the payment was created. A payment is never paid before it is created, so this can only prove 'after'. */
  paymentCreatedAt: string | null;
  /** The coach's cancel request, or (no request) the time Razorpay ended the subscription. Null: not known. */
  cancelledAt: string | null;
  /** When we saved the cancel: never earlier than the cancel itself. */
  confirmedAt: string | null;
};

export function chargeTiming(i: ChargeTimingInput): ChargeTiming {
  const paid = ms(i.invoicePaidAt);
  const created = ms(i.paymentCreatedAt);
  const cut = ms(i.cancelledAt);
  // The same moment counts as after: a payment in progress during the cancel goes back to the coach.
  if (cut !== null && paid !== null) return paid < cut ? 'before' : 'after';
  const limit = cut ?? ms(i.confirmedAt);
  if (limit !== null && ((paid !== null && paid >= limit) || (created !== null && created >= limit))) return 'after';
  return 'unknown';
}

/** A person's note on a payment, set before refunding it. */
export type RefundMark = 'our_mistake' | 'ends_plan';

export type BillingPaymentFacts = {
  id: string;
  subscriptionId: string | null;
  status: string;
  amountMinor: number;
  /** The plan's list price when the payment was taken. */
  listAmountMinor: number | null;
  /** The period the invoice says this payment covers; null when it was never saved. */
  periodStart: string | null;
  periodEnd: string | null;
  chargeAfterCancel: boolean;
  refundMark: RefundMark | null;
};

/** 'ends_plan', 'not_current_payment' (recorded only) or 'unverified' (recorded, a person must look). */
export type RefundVerdict = 'ends_plan' | 'not_current_payment' | 'unverified';

export type RefundVerdictInput = {
  paymentId: string;
  /** Every payment of the workspace we have saved, the refunded one included. */
  payments: readonly BillingPaymentFacts[];
  currentSubscriptionId: string | null;
  currentPeriodEnd: string | null;
  /** Payment ids Razorpay lists as paid for the same period. Null: it was not read, so nothing may end. */
  periodPaymentIds: readonly string[] | null;
};

export function refundVerdict(i: RefundVerdictInput): RefundVerdict {
  const me = i.payments.find((p) => p.id === i.paymentId);
  if (!me) return 'unverified';
  if (me.subscriptionId === null || me.subscriptionId !== i.currentSubscriptionId) return 'not_current_payment';
  if (me.refundMark === 'our_mistake' || me.chargeAfterCancel) return 'not_current_payment';

  const start = ms(me.periodStart);
  const end = ms(me.periodEnd);
  const current = ms(i.currentPeriodEnd);
  if (start === null || end === null || current === null) return 'unverified';
  if (end < current) return 'not_current_payment';
  if (end > current) return 'unverified';

  let unknownPeriod = false;
  for (const o of i.payments) {
    if (o.id === me.id || o.status !== 'captured') continue;
    const oStart = ms(o.periodStart);
    const oEnd = ms(o.periodEnd);
    if (oStart === null || oEnd === null) {
      unknownPeriod = true;
    } else if (oStart < end && oEnd > start) {
      return 'not_current_payment'; // the period is still paid for
    } else if (oStart >= end && o.subscriptionId === me.subscriptionId && !o.chargeAfterCancel) {
      return 'not_current_payment'; // a newer payment of this subscription
    }
  }
  const given = (id: string) => i.payments.some((p) => p.id === id && (p.status === 'refunded' || p.status === 'dispute_lost'));
  if (i.periodPaymentIds?.some((id) => id !== me.id && !given(id))) return 'not_current_payment'; // paid, not saved here yet

  // Not the plan's price: possibly Razorpay's small card check, which it refunds by itself.
  if (unknownPeriod || i.periodPaymentIds === null || me.amountMinor !== me.listAmountMinor) return 'unverified';
  return 'ends_plan';
}

export type CancelOutcome =
  | { kind: 'kept_until'; until: string }
  | { kind: 'ends_today' }
  | { kind: 'trial_continues' }
  | { kind: 'already_cancelled'; until: string | null }
  | { kind: 'nothing_to_cancel' };

/** What "Cancel plan" does now. The dialog and the server both use this, so they can't disagree. */
export function cancelOutcome(
  s: BillingSnapshot,
  facts: { hasSubscription: boolean; trialEndsAt: string | null },
  now: Date,
): CancelOutcome {
  const end = ms(s.currentPeriodEnd);
  const timeLeft = end !== null && end > now.getTime();
  if (s.status === 'cancelled') return { kind: 'already_cancelled', until: timeLeft && s.tier ? s.currentPeriodEnd : null };
  if (!facts.hasSubscription) return { kind: 'nothing_to_cancel' };
  switch (s.status) {
    case 'active':
    case 'past_due':
      return timeLeft && s.currentPeriodEnd ? { kind: 'kept_until', until: s.currentPeriodEnd } : { kind: 'ends_today' };
    case 'trialing':
    case 'free': // the trial ended and the first charge is not in yet
      return s.status === 'trialing' && (ms(facts.trialEndsAt) ?? 0) > now.getTime() ? { kind: 'trial_continues' } : { kind: 'ends_today' };
    default:
      return { kind: 'nothing_to_cancel' };
  }
}
