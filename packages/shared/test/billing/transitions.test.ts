import { describe, expect, it } from 'vitest';
import { applyBillingIntent, type BillingSnapshot } from '../../src/billing/transitions';

const base: BillingSnapshot = {
  status: 'active',
  tier: 'pro',
  interval: 'monthly',
  currentPeriodEnd: '2027-01-10T00:00:00Z',
  cancelAtPeriodEnd: false,
  pastDueSince: null,
};
const snap = (o: Partial<BillingSnapshot>): BillingSnapshot => ({ ...base, ...o });
const NOW = new Date('2026-12-14T00:00:00Z');
const charged = (end: string) => ({
  kind: 'charged' as const,
  tier: 'pro' as const,
  interval: 'monthly' as const,
  periodEnd: end,
});
const empty = { tier: null, interval: null, currentPeriodEnd: null };

describe('applyBillingIntent', () => {
  it('trialing + authenticated stays trialing', () => {
    const r = applyBillingIntent(snap({ status: 'trialing', ...empty }), { kind: 'authenticated' }, NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'trialing' } });
  });

  it.each(['trialing', 'free', 'lapsed', 'cancelled'] as const)('%s + charged becomes active', (status) => {
    const r = applyBillingIntent(snap({ status, ...empty }), charged('2027-01-14T00:00:00Z'), NOW);
    expect(r).toMatchObject({
      ok: true,
      next: { status: 'active', tier: 'pro', interval: 'monthly', currentPeriodEnd: '2027-01-14T00:00:00Z' },
    });
  });

  it('active renewal moves the period', () => {
    const r = applyBillingIntent(base, charged('2027-02-10T00:00:00Z'), NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'active', currentPeriodEnd: '2027-02-10T00:00:00Z' } });
  });

  it('the same charge twice is harmless', () => {
    const r = applyBillingIntent(base, charged('2027-01-10T00:00:00Z'), NOW);
    expect(r).toMatchObject({ ok: true, next: base });
  });

  it('refuses an older charge (backwards move)', () => {
    expect(applyBillingIntent(base, charged('2026-12-10T00:00:00Z'), NOW)).toMatchObject({ ok: false, reason: 'stale' });
  });

  it('refuses a charge older than the period of a cancelled plan', () => {
    const r = applyBillingIntent(snap({ status: 'cancelled' }), charged('2026-12-20T00:00:00Z'), NOW);
    expect(r).toMatchObject({ ok: false, reason: 'stale' });
  });

  it.each(['refund_full', 'dispute_lost', 'halted', 'cancelled', 'completed'] as const)(
    'after %s, a late or duplicate charge for the same period stays stale',
    (kind) => {
      const ended = applyBillingIntent(base, kind === 'refund_full' || kind === 'dispute_lost' ? { kind, verdict: 'ends_plan' } : { kind }, NOW);
      if (!ended.ok) throw new Error('setup');
      expect(ended.next.currentPeriodEnd).toBe(base.currentPeriodEnd);
      expect(applyBillingIntent(ended.next, charged(base.currentPeriodEnd!), NOW)).toMatchObject({ ok: false, reason: 'stale' });
      expect(applyBillingIntent(ended.next, charged('2026-12-20T00:00:00Z'), NOW)).toMatchObject({ ok: false, reason: 'stale' });
    },
  );

  it('after a lapse, a strictly later charge re-activates', () => {
    const ended = applyBillingIntent(base, { kind: 'refund_full', verdict: 'ends_plan' }, NOW);
    if (!ended.ok) throw new Error('setup');
    expect(applyBillingIntent(ended.next, charged('2027-02-10T00:00:00Z'), NOW)).toMatchObject({ ok: true, next: { status: 'active' } });
  });

  it('a bad date on either side is refused as invalid', () => {
    expect(applyBillingIntent(base, charged('not a date'), NOW)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(applyBillingIntent(snap({ currentPeriodEnd: 'garbage' }), charged('2027-02-10T00:00:00Z'), NOW)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(applyBillingIntent(snap({ status: 'free', ...empty }), charged('nope'), NOW)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('active + pending becomes past_due and keeps the tier', () => {
    const r = applyBillingIntent(base, { kind: 'pending' }, NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'past_due', tier: 'pro', pastDueSince: NOW.toISOString() } });
  });

  it('past_due + pending keeps the original past-due date', () => {
    const r = applyBillingIntent(snap({ status: 'past_due', pastDueSince: '2026-12-01T00:00:00Z' }), { kind: 'pending' }, NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'past_due', pastDueSince: '2026-12-01T00:00:00Z' } });
  });

  it('past_due + charged returns to active and clears past due', () => {
    const r = applyBillingIntent(
      snap({ status: 'past_due', pastDueSince: '2026-12-01T00:00:00Z' }),
      charged('2027-02-10T00:00:00Z'),
      NOW,
    );
    expect(r).toMatchObject({ ok: true, next: { status: 'active', pastDueSince: null } });
  });

  it.each(['active', 'past_due'] as const)('%s + halted becomes lapsed', (status) => {
    const r = applyBillingIntent(snap({ status }), { kind: 'halted' }, NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'lapsed', tier: null, pastDueSince: null } });
  });

  it.each(['cancelled', 'completed'] as const)('active + %s keeps the plan until the paid period ends', (kind) => {
    const r = applyBillingIntent(base, { kind }, NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'cancelled', tier: 'pro', interval: 'monthly', currentPeriodEnd: base.currentPeriodEnd } });
  });

  it.each(['cancelled', 'completed'] as const)('%s with the paid period already over drops the plan', (kind) => {
    const r = applyBillingIntent(snap({ currentPeriodEnd: '2026-12-01T00:00:00Z' }), { kind }, NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'cancelled', tier: null, interval: null } });
  });

  it('a cancel clears a scheduled cancel and past-due state but keeps the tier', () => {
    const r = applyBillingIntent(snap({ status: 'past_due', cancelAtPeriodEnd: true, pastDueSince: '2026-12-13T00:00:00Z' }), { kind: 'cancelled' }, NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'cancelled', tier: 'pro', cancelAtPeriodEnd: false, pastDueSince: null } });
  });

  it('a refund of the current payment also ends a cancelled plan that still has time left', () => {
    const r = applyBillingIntent(snap({ status: 'cancelled' }), { kind: 'refund_full', verdict: 'ends_plan' }, NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'lapsed', tier: null }, flag: 'refund_full' });
  });

  it.each(['refund_full', 'dispute_lost'] as const)('%s of an older or duplicate payment flags it and keeps the plan', (kind) => {
    const r = applyBillingIntent(base, { kind, verdict: 'not_current_payment' }, NOW);
    expect(r).toMatchObject({ ok: true, next: base, flag: `${kind}_not_current_payment` });
  });

  it.each(['refund_full', 'dispute_lost'] as const)('%s lapses a paid workspace and flags it', (kind) => {
    const r = applyBillingIntent(base, { kind, verdict: 'ends_plan' }, NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'lapsed', tier: null }, flag: kind });
  });

  it('a scheduled cancel sets cancelAtPeriodEnd and keeps the plan', () => {
    const r = applyBillingIntent(base, { kind: 'cancel_scheduled' }, NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'active', tier: 'pro', cancelAtPeriodEnd: true } });
  });

  it('comped is never changed, only flagged', () => {
    const r = applyBillingIntent(snap({ status: 'comped' }), charged('2027-02-10T00:00:00Z'), NOW);
    expect(r).toMatchObject({ ok: true, next: { status: 'comped' }, flag: 'comped_with_subscription' });
  });

  it('a charge without a known tier is refused', () => {
    const r = applyBillingIntent(base, { kind: 'charged', tier: null, interval: null, periodEnd: '2027-02-10T00:00:00Z' }, NOW);
    expect(r).toMatchObject({ ok: false, reason: 'unknown_plan' });
  });

  it('ignore changes nothing', () => {
    expect(applyBillingIntent(base, { kind: 'ignore' }, NOW)).toMatchObject({ ok: true, next: base });
  });

  it('pending on a free workspace is refused', () => {
    expect(applyBillingIntent(snap({ status: 'free' }), { kind: 'pending' }, NOW)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it.each(['free', 'trialing'] as const)('halted on a %s workspace changes nothing (the dead subscription is released)', (status) => {
    const s = snap({ status });
    expect(applyBillingIntent(s, { kind: 'halted' }, NOW)).toMatchObject({ ok: true, next: s });
  });

  it.each(['lapsed', 'cancelled'] as const)('halted on a %s workspace is still refused', (status) => {
    expect(applyBillingIntent(snap({ status }), { kind: 'halted' }, NOW)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('does not change the input snapshot', () => {
    const copy = { ...base };
    applyBillingIntent(base, { kind: 'halted' }, NOW);
    expect(base).toEqual(copy);
  });
});
