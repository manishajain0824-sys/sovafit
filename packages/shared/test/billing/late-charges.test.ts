import { describe, expect, it } from 'vitest';
import {
  cancelledMoney,
  cancelOutcome,
  chargeTiming,
  refundVerdict,
  type BillingPaymentFacts,
  type RefundMark,
} from '../../src/billing/late-charges';
import { applyBillingIntent, type BillingIntent, type BillingSnapshot } from '../../src/billing/transitions';

const NOW = new Date('2027-01-05T00:00:00Z');
const T = { dec: '2026-12-10T00:00:00Z', jan: '2027-01-10T00:00:00Z', feb: '2027-02-10T00:00:00Z', mar: '2027-03-10T00:00:00Z' };
const active: BillingSnapshot = {
  status: 'active', tier: 'pro', interval: 'monthly', currentPeriodEnd: T.jan, cancelAtPeriodEnd: false, pastDueSince: null,
};
const pay = (id: string, o: Partial<BillingPaymentFacts> = {}): BillingPaymentFacts => ({
  id, subscriptionId: 'sub_1', status: 'captured', amountMinor: 199900, listAmountMinor: 199900,
  periodStart: T.dec, periodEnd: T.jan, invoicePaidAt: T.dec, chargeAfterCancel: false, refundMark: null, ...o,
});

describe('chargeTiming', () => {
  const cancelledAt = '2027-01-04T10:00:00Z';
  const t = (invoicePaidAt: string | null, paymentCreatedAt: string | null, cut: string | null = cancelledAt, confirmedAt: string | null = '2027-01-04T10:00:05Z') =>
    chargeTiming({ invoicePaidAt, paymentCreatedAt, cancelledAt: cut, confirmedAt });

  it('compares the invoice paid time with the cancel', () => {
    expect(t('2027-01-04T09:59:59Z', null)).toBe('before');
    expect(t('2027-01-04T10:00:01Z', null)).toBe('after');
  });
  it('the same moment counts as after (a payment in progress goes back to the coach)', () => {
    expect(t(cancelledAt, null)).toBe('after');
  });
  it('without the invoice time, a payment created after the cancel is after; one created before it proves nothing', () => {
    expect(t(null, '2027-01-04T10:00:01Z')).toBe('after');
    expect(t(null, '2027-01-04T09:00:00Z')).toBe('unknown');
  });
  it('without the cancel time, only a payment later than our record of the cancel is known', () => {
    expect(t('2027-01-04T11:00:00Z', null, null)).toBe('after');
    expect(t('2027-01-04T09:00:00Z', null, null)).toBe('unknown');
  });
  it('nothing known, or a bad date: unknown', () => {
    expect(t(null, null, null, null)).toBe('unknown');
    expect(t('nope', null)).toBe('unknown');
  });
});

describe('refundVerdict', () => {
  const v = (id: string, payments: BillingPaymentFacts[], o: { sub?: string | null; end?: string | null; ids?: string[] | null } = {}) =>
    refundVerdict({
      paymentId: id, payments, currentSubscriptionId: o.sub === undefined ? 'sub_1' : o.sub,
      currentPeriodEnd: o.end === undefined ? T.jan : o.end, periodPaymentIds: o.ids === undefined ? [id] : o.ids,
    });

  it('the only payment for the current period ends the plan', () => expect(v('p1', [pay('p1', { status: 'refunded' })])).toBe('ends_plan'));
  it('point 1: another subscription, or none', () => {
    expect(v('p1', [pay('p1')], { sub: 'sub_2' })).toBe('not_current_payment');
    expect(v('p1', [pay('p1', { subscriptionId: null })], { sub: null })).toBe('not_current_payment');
  });
  it('point 1: an older period', () => expect(v('p1', [pay('p1')], { end: T.feb })).toBe('not_current_payment'));
  it('point 2: another captured payment covers the period, on any subscription', () => {
    expect(v('p1', [pay('p1'), pay('p2')])).toBe('not_current_payment');
    expect(v('p1', [pay('p1'), pay('p2', { subscriptionId: 'sub_2' })])).toBe('not_current_payment');
  });
  it('point 2: a refunded or disputed one does not', () => {
    expect(v('p1', [pay('p1'), pay('p2', { status: 'refunded' })], { ids: ['p1', 'p2'] })).toBe('ends_plan');
    expect(v('p1', [pay('p1'), pay('p2', { status: 'dispute_lost' })])).toBe('ends_plan');
  });
  it('point 2: Razorpay knows a second payment we have not saved', () => expect(v('p1', [pay('p1')], { ids: ['p1', 'p2'] })).toBe('not_current_payment'));
  it('point 3: marked as our mistake, or charged after a cancel', () => {
    expect(v('p1', [pay('p1', { refundMark: 'our_mistake' })])).toBe('not_current_payment');
    expect(v('p1', [pay('p1', { chargeAfterCancel: true })])).toBe('not_current_payment');
  });
  it('point 4: an amount that is not the plan price is never trusted (a card check)', () => {
    expect(v('p1', [pay('p1', { amountMinor: 500 })])).toBe('unverified');
    expect(v('p1', [pay('p1', { listAmountMinor: null })])).toBe('unverified');
  });
  it('anything we do not know is unverified, never the end of a plan', () => {
    expect(v('p1', [pay('p1')], { ids: null })).toBe('unverified');
    expect(v('p1', [pay('p1', { periodStart: null, periodEnd: null })])).toBe('unverified');
    expect(v('p1', [pay('p1'), pay('p2', { periodStart: null, periodEnd: null })])).toBe('unverified');
    expect(v('p1', [pay('p1')], { end: null })).toBe('unverified');
    expect(v('p1', [pay('p1', { periodEnd: T.feb })])).toBe('unverified');
    expect(v('p9', [pay('p1')])).toBe('unverified');
  });
  it('a newer payment of the subscription keeps the plan; one taken after the cancel does not', () => {
    const newer = { periodStart: T.jan, periodEnd: T.feb };
    expect(v('p1', [pay('p1'), pay('p2', newer)])).toBe('not_current_payment');
    expect(v('p1', [pay('p1'), pay('p2', { ...newer, chargeAfterCancel: true })])).toBe('ends_plan');
  });
});

describe('cancelledMoney: charges already counted when the cancel arrives', () => {
  const CUT = '2027-01-04T10:00:00Z';
  const first = pay('p1');
  const late = pay('p2', { periodStart: T.jan, periodEnd: T.feb, invoicePaidAt: '2027-01-04T10:30:00Z' });
  const m = (payments: BillingPaymentFacts[], end: string | null = T.feb, cancelledAt: string | null = CUT) =>
    cancelledMoney({ payments, subscriptionId: 'sub_1', currentPeriodEnd: end, cancelledAt });

  it('nothing late: nothing to do', () => expect(m([first], T.jan)).toEqual({ kind: 'none' }));
  it('a late charge moved the date: back to the end of the last period paid in time', () =>
    expect(m([first, late])).toEqual({ kind: 'restore', periodEnd: T.jan }));
  it('two late charges: the same', () =>
    expect(m([first, late, pay('p3', { periodStart: T.feb, periodEnd: T.mar, invoicePaidAt: '2027-01-04T11:00:00Z' })], T.mar)).toEqual({ kind: 'restore', periodEnd: T.jan }));
  it('a late charge that never moved the date: only the refund is due', () => expect(m([first, late], T.jan)).toEqual({ kind: 'refund_due' }));
  it.each([
    ['no earlier payment', [late], T.feb],
    ['the earlier payment has no period', [pay('p1', { periodStart: null, periodEnd: null }), late], T.feb],
    ['the earlier payment has no invoice time', [pay('p1', { invoicePaidAt: null }), late], T.feb],
    ['the earlier payment was refunded', [pay('p1', { status: 'refunded' }), late], T.feb],
    ['the late payment has no period', [first, { ...late, periodStart: null, periodEnd: null }], T.feb],
    ['the date is not the late payment\'s', [first, late], T.mar],
  ] as const)('not proven (%s): the date stays, a person checks it', (_n, payments, end) => expect(m([...payments], end)).toEqual({ kind: 'check_date' }));
  it('the time of the cancel, or of a charge, is not known: a person checks', () => {
    expect(m([first, late], T.feb, null)).toEqual({ kind: 'unverified' });
    expect(m([pay('p1', { invoicePaidAt: null })], T.jan)).toEqual({ kind: 'unverified' });
  });
  it('another subscription\'s payments are ignored', () => expect(m([first, { ...late, subscriptionId: 'sub_2' }], T.jan)).toEqual({ kind: 'none' }));
});

describe('cancelOutcome', () => {
  const o = (s: Partial<BillingSnapshot>, hasSubscription = true, trialEndsAt: string | null = null) =>
    cancelOutcome({ ...active, ...s }, { hasSubscription, trialEndsAt }, NOW);
  it('paid, or payment failed with time left: kept to the period end', () => {
    expect(o({})).toEqual({ kind: 'kept_until', until: T.jan });
    expect(o({ status: 'past_due' })).toEqual({ kind: 'kept_until', until: T.jan });
  });
  it('payment failed and the paid time over: ends today', () => expect(o({ status: 'past_due', currentPeriodEnd: T.dec })).toEqual({ kind: 'ends_today' }));
  it('trial: untouched while it runs, Free today once it is over', () => {
    expect(o({ status: 'trialing', currentPeriodEnd: null }, true, T.jan)).toEqual({ kind: 'trial_continues' });
    expect(o({ status: 'trialing', currentPeriodEnd: null }, true, T.dec)).toEqual({ kind: 'ends_today' });
    expect(o({ status: 'free', currentPeriodEnd: null })).toEqual({ kind: 'ends_today' });
  });
  it('already cancelled: the same date, or none once it has ended', () => {
    expect(o({ status: 'cancelled' })).toEqual({ kind: 'already_cancelled', until: T.jan });
    expect(o({ status: 'cancelled', tier: null, currentPeriodEnd: T.dec }, false)).toEqual({ kind: 'already_cancelled', until: null });
  });
  it.each(['free', 'lapsed', 'comped'] as const)('%s without a subscription: nothing to cancel', (status) =>
    expect(o({ status }, false)).toEqual({ kind: 'nothing_to_cancel' }));
  it.each(['lapsed', 'comped'] as const)('%s with a subscription Razorpay may still have: only the payments stop, the plan stays as it is', (status) =>
    expect(o({ status, currentPeriodEnd: T.jan })).toEqual({ kind: 'payments_stop' }));
});

// The rules put together, the way billing_apply does it: payments are saved first, then the plan is decided.
type Ev =
  | { id: string; on: 'paid'; pay: string; start: string; end: string; at: string; sub?: string; amount?: number }
  | { id: string; on: 'cancel'; at: string }
  | { id: string; on: 'refund'; pay: string; partial?: boolean; known?: string[] };

function run(events: Ev[], o: { start?: BillingSnapshot; marks?: Record<string, RefundMark> } = {}) {
  let s = o.start ?? active;
  let cut: string | null = null;
  const seen = new Set<string>();
  const payments: BillingPaymentFacts[] = [];
  const flags: string[] = [];
  const step = (i: BillingIntent) => {
    const r = applyBillingIntent(s, i, NOW);
    if (r.ok) s = r.next;
    const flag = r.ok ? r.flag : r.reason;
    if (flag) flags.push(flag);
    return flag;
  };
  for (const e of events) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    if (e.on === 'cancel') {
      cut = e.at;
      const money = cancelledMoney({ payments, subscriptionId: 'sub_1', currentPeriodEnd: s.currentPeriodEnd, cancelledAt: cut });
      for (const p of payments) if (p.subscriptionId === 'sub_1' && p.invoicePaidAt && p.invoicePaidAt >= cut) p.chargeAfterCancel = true;
      step({ kind: 'cancelled', money });
    } else if (e.on === 'paid') {
      const p = pay(e.pay, { subscriptionId: e.sub ?? 'sub_1', periodStart: e.start, periodEnd: e.end, invoicePaidAt: e.at, refundMark: o.marks?.[e.pay] ?? null });
      if (!payments.some((x) => x.id === e.pay)) payments.push(p);
      if (e.sub) {
        flags.push('second_subscription'); // the database refuses it before any rule here
        continue;
      }
      const onCancelled = cut === null ? undefined : chargeTiming({ invoicePaidAt: e.at, paymentCreatedAt: e.at, cancelledAt: cut, confirmedAt: cut });
      if (step({ kind: 'charged', tier: 'pro', interval: 'monthly', periodEnd: e.end, ...(onCancelled ? { onCancelled } : {}) }) === 'charge_after_cancel')
        payments.find((x) => x.id === e.pay)!.chargeAfterCancel = true;
    } else {
      const p = payments.find((x) => x.id === e.pay);
      if (!p) {
        flags.push('unknown_payment');
        continue;
      }
      if (!e.partial) p.status = 'refunded';
      const verdict = refundVerdict({
        paymentId: e.pay, payments, currentSubscriptionId: 'sub_1', currentPeriodEnd: s.currentPeriodEnd, periodPaymentIds: e.known ?? [e.pay],
      });
      step(e.partial ? { kind: 'refund_partial', mark: p.refundMark, verdict } : { kind: 'refund_full', verdict });
    }
  }
  return { s, flags, payments };
}
const twice = (events: Ev[]) => events.flatMap((e) => [e, e]);
const permutations = (xs: Ev[]): Ev[][] =>
  xs.length < 2 ? [xs] : xs.flatMap((x, i) => permutations(xs.filter((_, j) => j !== i)).map((p) => [x, ...p]));

const paid = (id: string, o: Partial<Extract<Ev, { on: 'paid' }>> = {}): Ev => ({ id: `e_${id}`, on: 'paid', pay: id, start: T.dec, end: T.jan, at: T.dec, ...o });
const refund = (id: string, o: Partial<Extract<Ev, { on: 'refund' }>> = {}): Ev => ({ id: `r_${id}`, on: 'refund', pay: id, ...o });
const cancel: Ev = { id: 'c', on: 'cancel', at: '2027-01-04T10:00:00Z' };

describe.each([['once', (e: Ev[]) => e], ['twice', twice]] as const)('money around a cancel, every event %s', (_n, rep) => {
  it.each(['p1', 'p2'])('double charge, %s refunded: the plan runs to the same date', (id) => {
    const { s, flags } = run(rep([paid('p1'), paid('p2'), refund(id)]));
    expect(s).toEqual(active);
    expect(flags).toEqual(['refund_full_not_current_payment']);
  });
  it.each([['p1', 'p2'], ['p2', 'p1']])('double charge, both refunded (%s first): the plan ends', (a, b) => {
    const { s } = run(rep([paid('p1'), paid('p2'), refund(a), refund(b)]));
    expect(s).toMatchObject({ status: 'lapsed', tier: null });
  });
  it('double charge, the refund arrives before the second payment is saved: the plan runs', () => {
    const { s } = run(rep([paid('p1'), refund('p1', { known: ['p1', 'p2'] }), paid('p2')]));
    expect(s).toEqual(active);
  });
  it('double charge across two subscriptions: the plan runs, also after the second is refunded', () => {
    const { s } = run(rep([paid('p1'), paid('p2', { sub: 'sub_2' }), refund('p2')]));
    expect(s).toEqual(active);
  });
  it('charge after cancelling, then its refund: cancelled, same date, flagged', () => {
    const late = paid('p2', { start: T.jan, end: T.feb, at: '2027-01-04T10:00:01Z' });
    const { s, flags, payments } = run(rep([paid('p1'), cancel, late, refund('p2')]));
    expect(s).toMatchObject({ status: 'cancelled', tier: 'pro', currentPeriodEnd: T.jan });
    expect(flags).toEqual(['charge_after_cancel', 'refund_full_not_current_payment']);
    expect(payments.find((p) => p.id === 'p2')?.chargeAfterCancel).toBe(true);
  });
  it('charged after the cancel at Razorpay: the same date, whichever event comes first', () => {
    const late = paid('p2', { start: T.jan, end: T.feb, at: '2027-01-04T10:30:00Z' });
    for (const order of [[cancel, late], [late, cancel]]) {
      const { s, flags, payments } = run(rep([paid('p1'), ...order]));
      expect(s).toMatchObject({ status: 'cancelled', tier: 'pro', currentPeriodEnd: T.jan });
      expect(flags).toEqual(['charge_after_cancel']);
      expect(payments.find((p) => p.id === 'p2')?.chargeAfterCancel).toBe(true);
    }
  });
  it('charge after cancelling when the plan is already Free: stays Free, flagged', () => {
    const start = { ...active, status: 'cancelled' as const, tier: null, interval: null, currentPeriodEnd: T.dec };
    const { s, flags } = run(rep([cancel, paid('p2', { end: T.feb, at: '2027-01-04T11:00:00Z' })]), { start });
    expect(s).toEqual(start);
    expect(flags).toEqual(['charge_after_cancel']);
  });
  it('renewal paid before the cancel, event after it: the period counts and the plan stays cancelled', () => {
    const { s, flags } = run(rep([paid('p1'), cancel, paid('p2', { start: T.jan, end: T.feb, at: '2027-01-04T09:00:00Z' })]));
    expect(s).toMatchObject({ status: 'cancelled', tier: 'pro', currentPeriodEnd: T.feb });
    expect(flags).toEqual([]);
  });
  it('that renewal ends in the same place whichever event comes first', () => {
    for (const order of permutations([paid('p1'), cancel, paid('p2', { start: T.jan, end: T.feb, at: '2027-01-04T09:00:00Z' })]))
      expect(run(rep(order)).s).toMatchObject({ status: 'cancelled', tier: 'pro', currentPeriodEnd: T.feb });
  });
  it('full refund of the latest payment ends the plan; of an older one it is only recorded', () => {
    const two = [paid('p1'), paid('p2', { start: T.jan, end: T.feb })];
    expect(run(rep([...two, refund('p2')])).s).toMatchObject({ status: 'lapsed', tier: null });
    const older = run(rep([...two, refund('p1')]));
    expect(older.s).toMatchObject({ status: 'active', currentPeriodEnd: T.feb });
    expect(older.flags).toEqual(['refund_full_not_current_payment']);
  });
  it('partial refund: nothing without the mark; the plan ends with it', () => {
    const events = rep([paid('p1'), refund('p1', { partial: true })]);
    expect(run(events)).toMatchObject({ s: active, flags: [] });
    expect(run(events, { marks: { p1: 'our_mistake' } }).s).toEqual(active);
    expect(run(events, { marks: { p1: 'ends_plan' } })).toMatchObject({ s: { status: 'lapsed', tier: null }, flags: ['refund_partial'] });
  });
});

describe('applyBillingIntent: a cancel with late money', () => {
  const plan: BillingSnapshot = { ...active, currentPeriodEnd: T.feb };
  it('restored date: the plan runs to it, or is Free when it has passed', () => {
    expect(applyBillingIntent(plan, { kind: 'cancelled', money: { kind: 'restore', periodEnd: T.jan } }, NOW)).toEqual({
      ok: true, next: { ...plan, status: 'cancelled', currentPeriodEnd: T.jan }, flag: 'charge_after_cancel',
    });
    expect(applyBillingIntent(plan, { kind: 'cancelled', money: { kind: 'restore', periodEnd: T.dec } }, NOW)).toMatchObject({
      next: { status: 'cancelled', tier: null, currentPeriodEnd: T.dec }, flag: 'charge_after_cancel',
    });
  });
  it.each([['check_date', 'charge_after_cancel_check_date'], ['unverified', 'charge_after_cancel_unverified'], ['refund_due', 'charge_after_cancel']] as const)(
    '%s: the date stays and it is flagged', (kind, flag) =>
      expect(applyBillingIntent(plan, { kind: 'completed', money: { kind } }, NOW)).toEqual({ ok: true, next: { ...plan, status: 'cancelled' }, flag }));
});

describe('applyBillingIntent on a cancelled subscription', () => {
  const cancelled: BillingSnapshot = { ...active, status: 'cancelled' };
  const charge = (onCancelled: 'before' | 'after' | 'unknown', end = T.feb) =>
    ({ kind: 'charged', tier: 'pro', interval: 'monthly', periodEnd: end, onCancelled }) as const;

  it('an unproven time changes nothing and is flagged', () =>
    expect(applyBillingIntent(cancelled, charge('unknown'), NOW)).toEqual({ ok: true, next: cancelled, flag: 'charge_after_cancel_unverified' }));
  it('a period already known stays stale', () =>
    expect(applyBillingIntent(cancelled, charge('before', T.jan), NOW)).toMatchObject({ ok: false, reason: 'stale' }));
  it('a first charge paid before the cancel gives the paid time, not a running plan', () => {
    const free: BillingSnapshot = { ...active, status: 'free', tier: null, interval: null, currentPeriodEnd: null };
    expect(applyBillingIntent(free, charge('before'), NOW)).toMatchObject({ ok: true, next: { status: 'cancelled', tier: 'pro', currentPeriodEnd: T.feb } });
  });
  it('a counted period that is already over leaves Free', () => {
    const old = { ...cancelled, currentPeriodEnd: '2026-11-10T00:00:00Z' };
    expect(applyBillingIntent(old, charge('before', T.dec), NOW)).toMatchObject({ ok: true, next: { status: 'cancelled', tier: null, currentPeriodEnd: T.dec } });
  });
  it.each(['before', 'after'] as const)('%s, while a plan is running: that plan is untouched', (w) => {
    const r = applyBillingIntent(active, charge(w), NOW);
    expect(r.ok ? r.next : active).toEqual(active);
  });
  it('comped stays comped', () => expect(applyBillingIntent({ ...active, status: 'comped' }, charge('after'), NOW)).toMatchObject({ next: { status: 'comped' } }));
});
