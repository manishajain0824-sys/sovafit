// Razorpay webhook event name -> what we do about it (billing plan §1.3). The event body is never trusted for state:
// 'refetch' means "store it, re-read the subscription/payment from Razorpay, then decide". Charge facts (tier,
// period) come from the re-fetched subscription, so 'charged' here carries none.

export type EventIntentKind =
  | 'authenticated'
  | 'charged'
  | 'pending'
  | 'halted'
  | 'cancelled'
  | 'completed'
  | 'refund_full'
  | 'dispute_lost'
  | 'refetch'
  | 'ignore';

export type EventIntent = { kind: EventIntentKind };

const BY_EVENT: Record<string, EventIntentKind> = {
  'subscription.authenticated': 'authenticated',
  'subscription.activated': 'charged',
  'subscription.charged': 'charged',
  'subscription.pending': 'pending',
  'subscription.halted': 'halted',
  'subscription.cancelled': 'cancelled',
  'subscription.completed': 'completed',
  'payment.dispute.lost': 'dispute_lost',
  'subscription.updated': 'refetch',
  'subscription.paused': 'refetch',
  'subscription.resumed': 'refetch',
  'payment.captured': 'refetch',
  'payment.failed': 'refetch',
  'refund.failed': 'refetch',
  'payment.dispute.created': 'refetch',
  'payment.dispute.won': 'refetch',
  'payment.dispute.closed': 'refetch',
};

export function razorpayEventIntent(
  event: string,
  amounts?: { refundMinor?: number; paymentMinor?: number },
): EventIntent {
  if (event === 'refund.processed') {
    const { refundMinor, paymentMinor } = amounts ?? {};
    const full = typeof refundMinor === 'number' && typeof paymentMinor === 'number' && paymentMinor > 0 && refundMinor >= paymentMinor;
    return { kind: full ? 'refund_full' : 'refetch' };
  }
  return { kind: Object.hasOwn(BY_EVENT, event) ? BY_EVENT[event]! : 'ignore' };
}
