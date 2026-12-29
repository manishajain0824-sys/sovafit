// Subscription state transitions (billing plan §1.4). Pure: the database function billing_apply mirrors this table.
// An intent is what a re-fetched Razorpay subscription/payment means for us; it is never read from the event body.
import { instantMs } from '../awards/ladder';
import type { CancelledMoney, ChargeTiming, RefundMark, RefundVerdict } from './late-charges';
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
  // onCancelled: only for a charge on a subscription that was cancelled (chargeTiming); periodEnd is then the end of the
  // period that payment covers. 'before' counts, but never makes the plan active again.
  | { kind: 'charged'; tier: TierCode | null; interval: IntervalCode | null; periodEnd: string; onCancelled?: ChargeTiming }
  | { kind: 'pending' }
  | { kind: 'halted' }
  // money: cancelledMoney() over the saved payments, for a charge after the cancel whose event came first.
  | { kind: 'cancelled'; money?: CancelledMoney }
  | { kind: 'completed'; money?: CancelledMoney }
  | { kind: 'cancel_scheduled' }
  // verdict: refundVerdict() over the saved payments. Only 'ends_plan' ends the plan; anything else is recorded and flagged.
  | { kind: 'refund_full'; verdict: RefundVerdict }
  | { kind: 'dispute_lost'; verdict: RefundVerdict }
  // A partial refund changes nothing unless a person marked the payment 'ends_plan' first.
  | { kind: 'refund_partial'; mark: RefundMark | null; verdict: RefundVerdict }
  | { kind: 'ignore' };

type RefundKind = 'refund_full' | 'refund_partial' | 'dispute_lost';
export type BillingFlag =
  | RefundKind
  | `${RefundKind}_not_current_payment`
  | `${RefundKind}_unverified`
  | 'charge_after_cancel'
  | 'charge_after_cancel_unverified'
  | 'charge_after_cancel_check_date'
  | 'comped_with_subscription';

export type TransitionResult =
  | { ok: true; next: BillingSnapshot; flag?: BillingFlag }
  | { ok: false; reason: 'stale' | 'unknown_plan' | 'invalid' | 'charge_on_ended_subscription' };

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
      // Refund due: recorded, and nothing about the plan moves.
      if (intent.onCancelled === 'after') return { ok: true, next: { ...s }, flag: 'charge_after_cancel' };
      if (!intent.tier || !intent.interval) return { ok: false, reason: 'unknown_plan' };
      if (intent.onCancelled === 'unknown') return { ok: true, next: { ...s }, flag: 'charge_after_cancel_unverified' };
      // A plan is running on something else: whose time this money bought is for a person to decide.
      if (intent.onCancelled === 'before' && paid) return { ok: false, reason: 'charge_on_ended_subscription' };
      if (s.currentPeriodEnd) {
        const incoming = instantMs(intent.periodEnd);
        const known = instantMs(s.currentPeriodEnd);
        if (Number.isNaN(incoming) || Number.isNaN(known)) return { ok: false, reason: 'invalid' };
        // Active/past_due: the same period again is a harmless duplicate. Lapsed/cancelled: only a strictly later one.
        const ended = intent.onCancelled === 'before' || s.status === 'lapsed' || s.status === 'cancelled';
        if (ended ? incoming <= known : incoming < known) return { ok: false, reason: 'stale' };
      } else if (Number.isNaN(instantMs(intent.periodEnd))) {
        return { ok: false, reason: 'invalid' };
      }
      if (intent.onCancelled === 'before') {
        const cancelled = { ...s, ...NO_PLAN, status: 'cancelled' as const, currentPeriodEnd: intent.periodEnd };
        const running = instantMs(intent.periodEnd) > now.getTime();
        return { ok: true, next: running ? { ...cancelled, tier: intent.tier, interval: intent.interval } : cancelled };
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
    case 'completed': {
      const kind = intent.money?.kind ?? 'none';
      const late = kind === 'refund_due' || kind === 'restore' || kind === 'check_date';
      if (paid) {
        // The coach paid for this period: the plan stays until it ends (the database's hourly job then drops it to Free).
        const currentPeriodEnd = intent.money?.kind === 'restore' ? intent.money.periodEnd : s.currentPeriodEnd;
        const end = currentPeriodEnd ? instantMs(currentPeriodEnd) : Number.NaN;
        const flag = kind === 'check_date' ? 'charge_after_cancel_check_date' : kind === 'unverified' ? 'charge_after_cancel_unverified' : 'charge_after_cancel';
        const next: BillingSnapshot =
          end > now.getTime()
            ? { ...s, currentPeriodEnd, status: 'cancelled', cancelAtPeriodEnd: false, pastDueSince: null }
            : { ...s, currentPeriodEnd, ...NO_PLAN, status: 'cancelled' };
        return kind === 'none' ? { ok: true, next } : { ok: true, next, flag };
      }
      return late ? { ok: true, next: { ...s }, flag: 'charge_after_cancel' } : same(s);
    }

    case 'cancel_scheduled':
      return paid ? { ok: true, next: { ...s, cancelAtPeriodEnd: true } } : same(s);

    case 'refund_full':
    case 'refund_partial':
    case 'dispute_lost': {
      if (intent.kind === 'refund_partial' && intent.mark !== 'ends_plan') return same(s);
      // A plan in force: paid, or cancelled with the paid period still running.
      const live = paid || (s.status === 'cancelled' && s.tier !== null && instantMs(s.currentPeriodEnd ?? '') > now.getTime());
      if (!live) return same(s);
      if (intent.verdict !== 'ends_plan') return { ok: true, next: { ...s }, flag: `${intent.kind}_${intent.verdict}` };
      return { ok: true, next: { ...s, ...NO_PLAN, status: 'lapsed' }, flag: intent.kind };
    }
  }
}
