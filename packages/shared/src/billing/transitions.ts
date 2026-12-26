// Subscription state transitions (billing plan §1.4). Pure: the database function billing_apply mirrors this table.
// An intent is what a re-fetched Razorpay subscription/payment means for us; it is never read from the event body.
import { instantMs } from '../awards/ladder';
import type { IntervalCode } from './tax';
import type { BillingStatus } from './trial';
import type { TierCode } from './price-book';

export type BillingSnapshot = {
  status: BillingStatus;
  tier: TierCode | null;
  interval: IntervalCode | null;
  /** ISO timestamp the paid period runs to. */
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  pastDueSince: string | null;
};

export type BillingIntent =
  | { kind: 'authenticated' }
  | { kind: 'charged'; tier: TierCode | null; interval: IntervalCode | null; periodEnd: string }
  | { kind: 'pending' }
  | { kind: 'halted' }
  | { kind: 'cancelled' }
  | { kind: 'completed' }
  | { kind: 'cancel_scheduled' }
  // currentPayment: the refunded / disputed payment is the latest one of the CURRENT subscription (default true).
  // Any other refunded payment is marked refunded and flagged; it never ends the plan.
  | { kind: 'refund_full'; currentPayment?: boolean }
  | { kind: 'dispute_lost'; currentPayment?: boolean }
  | { kind: 'ignore' };

export type BillingFlag =
  | 'refund_full'
  | 'dispute_lost'
  | 'refund_full_not_current_payment'
  | 'dispute_lost_not_current_payment'
  | 'comped_with_subscription';

export type TransitionResult =
  | { ok: true; next: BillingSnapshot; flag?: BillingFlag }
  | { ok: false; reason: 'stale' | 'unknown_plan' | 'invalid' };

const PAID: readonly BillingStatus[] = ['active', 'past_due'];
// currentPeriodEnd is kept on purpose: it is the last paid period, so a late or duplicate charge for it stays stale.
const NO_PLAN = { tier: null, interval: null, cancelAtPeriodEnd: false, pastDueSince: null } as const;

const same = (s: BillingSnapshot): TransitionResult => ({ ok: true, next: { ...s } });

export function applyBillingIntent(s: BillingSnapshot, intent: BillingIntent, now: Date): TransitionResult {
  if (intent.kind === 'ignore') return same(s);
  // An admin comp overrides everything; a live subscription on a comped workspace is flagged, never cancelled.
  if (s.status === 'comped') return { ok: true, next: { ...s }, flag: 'comped_with_subscription' };
  const paid = PAID.includes(s.status);

  switch (intent.kind) {
    case 'authenticated':
      return same(s);

    case 'charged': {
      if (!intent.tier || !intent.interval) return { ok: false, reason: 'unknown_plan' };
      if (s.currentPeriodEnd) {
        const incoming = instantMs(intent.periodEnd);
        const known = instantMs(s.currentPeriodEnd);
        if (Number.isNaN(incoming) || Number.isNaN(known)) return { ok: false, reason: 'invalid' };
        // Active/past_due: the same period again is a harmless duplicate. Lapsed/cancelled: only a strictly later one.
        const ended = s.status === 'lapsed' || s.status === 'cancelled';
        if (ended ? incoming <= known : incoming < known) return { ok: false, reason: 'stale' };
      } else if (Number.isNaN(instantMs(intent.periodEnd))) {
        return { ok: false, reason: 'invalid' };
      }
      return {
        ok: true,
        next: {
          status: 'active',
          tier: intent.tier,
          interval: intent.interval,
          currentPeriodEnd: intent.periodEnd,
          cancelAtPeriodEnd: s.cancelAtPeriodEnd && s.status === 'active' && s.tier === intent.tier,
          pastDueSince: null,
        },
      };
    }

    case 'pending':
      if (s.status === 'active') return { ok: true, next: { ...s, status: 'past_due', pastDueSince: now.toISOString() } };
      if (s.status === 'past_due') return same(s);
      return { ok: false, reason: 'invalid' };

    case 'halted':
      if (paid) return { ok: true, next: { ...s, ...NO_PLAN, status: 'lapsed' } };
      // A trial / Free workspace whose subscription never got its first charge: the database releases that dead
      // subscription (billing_release_subscription), so the status stays as it is. A halt for anything else is invalid.
      if (s.status === 'trialing' || s.status === 'free') return same(s);
      return { ok: false, reason: 'invalid' };

    case 'cancelled':
    case 'completed':
      if (paid) {
        // The coach paid for this period: the plan stays until it ends (the database's hourly job then drops it to Free).
        const end = s.currentPeriodEnd ? instantMs(s.currentPeriodEnd) : Number.NaN;
        if (end > now.getTime()) return { ok: true, next: { ...s, status: 'cancelled', cancelAtPeriodEnd: false, pastDueSince: null } };
        return { ok: true, next: { ...s, ...NO_PLAN, status: 'cancelled' } };
      }
      return same(s);

    case 'cancel_scheduled':
      return paid ? { ok: true, next: { ...s, cancelAtPeriodEnd: true } } : same(s);

    case 'refund_full':
    case 'dispute_lost': {
      // A plan in force: paid, or cancelled with the paid period still running.
      const live = paid || (s.status === 'cancelled' && s.tier !== null && instantMs(s.currentPeriodEnd ?? '') > now.getTime());
      if (!live) return same(s);
      if (intent.currentPayment === false) return { ok: true, next: { ...s }, flag: `${intent.kind}_not_current_payment` };
      return { ok: true, next: { ...s, ...NO_PLAN, status: 'lapsed' }, flag: intent.kind };
    }
  }
}
