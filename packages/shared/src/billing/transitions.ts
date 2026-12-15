// Subscription state transitions (billing plan §1.4). Pure: the database function billing_apply mirrors this table.
// An intent is what a re-fetched Razorpay subscription/payment means for us; it is never read from the event body.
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
  | { kind: 'refund_full' }
  | { kind: 'dispute_lost' }
  | { kind: 'ignore' };

export type BillingFlag = 'refund_full' | 'dispute_lost' | 'comped_with_subscription';

export type TransitionResult =
  | { ok: true; next: BillingSnapshot; flag?: BillingFlag }
  | { ok: false; reason: 'stale' | 'unknown_plan' | 'invalid' };

const PAID: readonly BillingStatus[] = ['active', 'past_due'];
const NO_PLAN = { tier: null, interval: null, currentPeriodEnd: null, cancelAtPeriodEnd: false, pastDueSince: null } as const;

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
      if (s.currentPeriodEnd && Date.parse(intent.periodEnd) < Date.parse(s.currentPeriodEnd)) {
        return { ok: false, reason: 'stale' };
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
      return { ok: false, reason: 'invalid' };

    case 'cancelled':
    case 'completed':
      if (paid) return { ok: true, next: { ...s, ...NO_PLAN, status: 'cancelled' } };
      return same(s);

    case 'cancel_scheduled':
      return paid ? { ok: true, next: { ...s, cancelAtPeriodEnd: true } } : same(s);

    case 'refund_full':
    case 'dispute_lost':
      return paid ? { ok: true, next: { ...s, ...NO_PLAN, status: 'lapsed' }, flag: intent.kind } : same(s);
  }
}
