import { describe, expect, it } from 'vitest';
import { razorpayEventIntent } from '../../src/billing/events';

describe('razorpayEventIntent', () => {
  it.each([
    ['subscription.authenticated', 'authenticated'],
    ['subscription.activated', 'charged'],
    ['subscription.charged', 'charged'],
    ['subscription.pending', 'pending'],
    ['subscription.halted', 'halted'],
    ['subscription.cancelled', 'cancelled'],
    ['subscription.completed', 'completed'],
    ['payment.dispute.lost', 'dispute_lost'],
  ])('%s -> %s', (event, kind) => {
    expect(razorpayEventIntent(event).kind).toBe(kind);
  });

  it.each([
    'subscription.updated',
    'subscription.paused',
    'subscription.resumed',
    'payment.captured',
    'payment.failed',
    'refund.failed',
    'payment.dispute.created',
    'payment.dispute.won',
    'payment.dispute.closed',
  ])('%s only needs a re-fetch', (event) => {
    expect(razorpayEventIntent(event).kind).toBe('refetch');
  });

  it('a full refund -> refund_full, a partial one -> refetch', () => {
    expect(razorpayEventIntent('refund.processed', { refundMinor: 1000, paymentMinor: 1000 }).kind).toBe('refund_full');
    expect(razorpayEventIntent('refund.processed', { refundMinor: 400, paymentMinor: 1000 }).kind).toBe('refetch');
  });

  it('a refund with missing or zero amounts is never treated as full', () => {
    expect(razorpayEventIntent('refund.processed').kind).toBe('refetch');
    expect(razorpayEventIntent('refund.processed', { refundMinor: 0, paymentMinor: 0 }).kind).toBe('refetch');
  });

  it('unknown events are ignored', () => {
    expect(razorpayEventIntent('order.paid').kind).toBe('ignore');
    expect(razorpayEventIntent('').kind).toBe('ignore');
  });
});
