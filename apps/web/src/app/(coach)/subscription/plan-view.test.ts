import { describe, expect, it } from 'vitest';
import type { BillingState, OwnerPayments, TrialState } from '@caltracker/shared';
import { planView, type PlanViewInput } from './plan-view';
import { WORDS } from './words';

// One test per approved picture (24 and 26 Dec 2026), named by its key, plus what the page must never say.
const NOW = Date.parse('2026-12-24T09:00:00Z');
const NEXT = '2027-01-14T00:00:00Z';
const pays = (o: Partial<OwnerPayments> = {}): OwnerPayments => ({
  cancelRequest: 'none', cancelRequestedAt: null, paymentsStoppedAt: null, mayStillCharge: true, newPlanBlocked: 'already_subscribed',
  endedPlan: null, cancelledOn: null, subscriptionPlan: { tier: 'pro', interval: 'month' },
  checkout: { countrySupported: true, consent: { version: 'words-2', sentence: 'Test: {plan}, each {period}, {price}.' } }, ...o,
});
const bill = (o: Partial<BillingState> = {}): BillingState => ({
  enforced: true, isOwner: true, clientsLockedOut: false, status: 'active', tier: 'pro', interval: 'month', limit: 30, active: 18, paused: 0,
  openInvites: 0, seatsInUse: 18, trialEndsAt: null, currentPeriodEnd: NEXT, cancelAtPeriodEnd: false, activeChoiceAt: null, choiceFree: true,
  nextChoiceAt: null, payments: pays(), ...o,
} as BillingState);
const view = (b: BillingState, more: Partial<PlanViewInput> = {}) =>
  planView({ billing: b, trial: { kind: 'none' }, market: 'usd', switches: { checkout: true, cancel: true }, paidAt: null, now: NOW, ...more });
const rows = (v: ReturnType<typeof view>) => Object.fromEntries(v.facts.map((f) => [f.label, f.value]));
const texts = (v: ReturnType<typeof view>) => v.question?.points.map((p) => (p.alert ? `! ${p.text}` : p.text));

const endedPlan = { tier: 'pro', endedAt: '2026-12-23T08:00:00Z', reason: 'payments_failed' } as const;
const over = (p: Partial<OwnerPayments> = {}, b: Partial<BillingState> = {}) =>
  bill({ status: 'lapsed', tier: 'free', interval: null, limit: 5, active: 3, seatsInUse: 3, currentPeriodEnd: null,
    payments: pays({ newPlanBlocked: 'old_plan_not_ended', endedPlan, ...p }), ...b });
const trial: TrialState = { kind: 'trial', daysLeft: 9, endsAt: '2027-01-02T09:00:00Z' };
const trialing = (p: Partial<OwnerPayments> = {}, b: Partial<BillingState> = {}) =>
  over(p, { status: 'trialing', limit: 15, trialEndsAt: '2027-01-02T09:00:00Z', ...b });

const DIALOG_FREE = 'You have 18, so you choose who stays active. The others are paused.';
const OVER_TEXT = 'You have 18 active clients and the Free plan holds 5. Choose who stays active. The others are paused, not deleted.';

describe('a running plan', () => {
  it('cancel-1: price, next payment and Cancel plan', () => {
    const v = view(bill());
    expect(v).toMatchObject({ title: 'Pro plan', chip: { tone: 'success', label: 'Active' }, paid: true, message: null, choose: null, whosActive: null });
    expect(rows(v)).toEqual({ Price: '$39 a month', 'Next payment': '14 January 2027' });
    expect(v.question?.kind).toBe('cancel');
  });
  it('cancel-2: what happens, and the red mark for who gets paused', () => {
    const v = view(bill());
    expect(v.question).toMatchObject({ title: 'Cancel your Pro plan?', note: null });
    expect(texts(v)).toEqual([
      'You keep Pro until **14 January 2027**. It’s already paid for.', 'No more payments after today.',
      `! Then you move to the Free plan, with up to 5 clients. ${DIALOG_FREE}`, 'Nothing is deleted.',
    ]);
  });
  it('cancel-3: with 5 clients or fewer nobody has to be chosen; the same while limits are not enforced', () => {
    for (const b of [bill({ active: 5 }), bill({ enforced: false })]) {
      expect(texts(view(b))?.[2]).toBe('Then you move to the Free plan, with up to 5 clients.');
    }
  });
  it('cancel-4: the refund line only within 7 days of paying: not after, not for a monthly plan, not when the day is unknown', () => {
    const note = (paidAt: string | null, interval: 'year' | 'month' = 'year') => view(bill({ interval }), { paidAt }).question?.note;
    const LINE = 'Paid in the last 7 days? Write to support@sovafit.app and we’ll refund the unused part of the year.';
    expect(note('2026-12-24T08:00:00Z')).toBe(LINE);
    expect(note('2026-12-17T09:00:00Z')).toBe(LINE);
    expect(note('2026-12-17T08:59:59Z')).toBeNull();
    expect(note(null)).toBeNull();
    expect(note('2026-12-24T08:00:00Z', 'month')).toBeNull();
  });
  it('cancel-4: yearly price and the refund line', () => {
    const v = view(bill({ interval: 'year' }), { paidAt: '2026-12-20T09:00:00Z' });
    expect(rows(v).Price).toBe('$390 a year');
    expect(v.question?.note).toBe('Paid in the last 7 days? Write to support@sovafit.app and we’ll refund the unused part of the year.');
  });
  it('cancel-7: cancelled, still paid for', () => {
    const v = view(bill({ status: 'cancelled', payments: pays({ cancelRequest: 'confirmed', mayStillCharge: false, newPlanBlocked: null, cancelledOn: '2026-12-24T08:00:00Z' }) }));
    expect(v).toMatchObject({ title: 'Pro plan', chip: { tone: 'warning', label: 'Ends 14 January' }, question: null, oldPlan: null, choose: null, paid: true });
    expect(rows(v)).toEqual({ 'Next payment': 'None', 'You cancelled': '24 December 2026', 'Pro until': '14 January 2027', 'After that': 'Free plan, up to 5 clients' });
    expect(v.note).toBe('Changed your mind? Write to support@sovafit.app before 14 January and we’ll keep it going.');
    expect(v.whosActive).toEqual({ title: 'Before 14 January', text: OVER_TEXT });
  });
  it('cancel-7 with another subscription left: never "None", and the other one gets its own card', () => {
    const v = view(bill({ status: 'cancelled', payments: pays({ cancelRequest: 'confirmed', cancelledOn: '2026-12-24T08:00:00Z' }) }));
    expect(rows(v)).not.toHaveProperty('Next payment');
    expect(v.oldPlan?.text).toBe('Razorpay may still try your card for it.');
    expect(v.question?.kind).toBe('stop');
  });
  it('cancel-8 and cancel-9: the last payment failed, so cancelling ends it today', () => {
    const v = view(bill({ status: 'past_due', currentPeriodEnd: '2026-12-23T00:00:00Z' }));
    expect(v.chip).toEqual({ tone: 'warning', label: 'Payment failed' });
    expect(rows(v)).toEqual({ Price: '$39 a month' });
    expect(v.note).toBe('Razorpay will try again and email you a link to update your card. Your clients can still train.');
    expect(texts(v)).toEqual([
      'Your last payment didn’t go through, so Pro **ends today**.', 'We won’t try your card again.',
      `! You move to the Free plan, with up to 5 clients. ${DIALOG_FREE}`, 'Nothing is deleted.',
    ]);
  });
  it.each(['open', 'unconfirmed'] as const)('wait-1 (%s): no next payment, no button, not called running or cancelled', (cancelRequest) => {
    for (const status of ['active', 'past_due'] as const) {
      const v = view(bill({ status, payments: pays({ cancelRequest, cancelRequestedAt: '2026-12-26T08:00:00Z' }) }));
      expect(v).toMatchObject({ chip: { tone: 'warning', label: 'Checking' }, question: null, note: null });
      expect(rows(v)).toEqual({ Price: '$39 a month', 'You asked to cancel': '26 December 2026' });
      expect(v.message).toEqual({ tone: 'waiting', text: 'We couldn’t confirm your cancellation yet. We’re checking with Razorpay. Please look here again tomorrow.' });
    }
  });
  it('wait-3: it failed, the plan still charges, and the button is back', () => {
    const v = view(bill({ payments: pays({ cancelRequest: 'failed' }) }));
    expect(v.chip?.label).toBe('Active');
    expect(rows(v)).toHaveProperty('Next payment');
    expect(v.message).toEqual({ tone: 'failed', text: 'We couldn’t cancel your plan. Please try again, or write to support@sovafit.app.' });
    expect(v.question?.kind).toBe('cancel');
  });
});

describe('a plan that is over', () => {
  it('stop-1: Razorpay may still try the card, so no new plan yet', () => {
    const v = view(over());
    expect(v).toMatchObject({ title: 'Free plan', chip: null, choose: 'later', whosActive: null, message: null, oldPlan: null, paid: false });
    expect(rows(v)).toEqual({ Clients: 'Up to 5', 'Your Pro plan': 'Ended 23 December 2026' });
    expect(v.note).toBe('Pro ended because your payments didn’t go through. Razorpay may still try your card.');
  });
  it('stop-1 for any other reason, or a confirmed stop with another subscription left: no cause is claimed', () => {
    expect(view(over({ endedPlan: { ...endedPlan, reason: 'refunded' } as never })).note).toBe('Razorpay may still try your card.');
    const more = view(over({ cancelRequest: 'confirmed', paymentsStoppedAt: '2026-12-26T08:00:00Z' }));
    expect(more.question?.kind).toBe('stop');
    expect(more.stopped).toBeNull();
    expect(rows(more)).not.toHaveProperty('Payments');
  });
  it('stop-2: the question', () => {
    const v = view(over());
    expect(v.question).toMatchObject({ kind: 'stop', title: 'Stop the payments?', note: null });
    expect(texts(v)).toEqual(['We’ll tell Razorpay to stop trying your card for your old Pro plan.', 'You stay on the Free plan.', 'Nothing is deleted.']);
  });
  it('stop-4 and stop-6: stopped, with its date when known, and plans can be chosen', () => {
    const done = { cancelRequest: 'confirmed', mayStillCharge: false, newPlanBlocked: null } as const;
    const v = view(over({ ...done, paymentsStoppedAt: '2026-12-26T08:00:00Z' }));
    expect(rows(v).Payments).toBe('Stopped 26 December 2026');
    expect(v).toMatchObject({ choose: 'picker', question: null, note: null });
    expect(v.stopped).toEqual({ title: null, fact: 'Payments', message: { tone: 'stopped', text: 'The payments are stopped. Your card won’t be tried again for your old Pro plan.' } });
    expect(rows(view(over(done))).Payments).toBe('Stopped');
  });
  it('stop-5: it failed; the red message takes the place of the grey sentence', () => {
    const v = view(over({ cancelRequest: 'failed' }));
    expect(v.message).toEqual({ tone: 'failed', text: 'We couldn’t stop the payments, so Razorpay may still try your card. Please try again, or write to support@sovafit.app.' });
    expect(v).toMatchObject({ note: null, choose: 'later' });
    expect(v.question?.kind).toBe('stop');
  });
  it('stop-7: more clients than Free holds', () => {
    expect(view(over({}, { active: 18 })).whosActive).toEqual({ title: 'Who’s active', text: OVER_TEXT });
    expect(view(over({}, { active: 18, enforced: false })).whosActive).toBeNull();
  });
  it('wait-2: not confirmed yet', () => {
    const v = view(over({ cancelRequest: 'unconfirmed' }));
    expect(v.message).toEqual({ tone: 'waiting', text: 'We couldn’t confirm the payments are stopped yet. We’re checking with Razorpay. Please look here again tomorrow.' });
    expect(v).toMatchObject({ question: null, note: null, choose: 'later' });
  });
  it('the paid time ran out and the hourly job has not been yet', () => {
    const v = view(bill({ status: 'cancelled', currentPeriodEnd: '2026-12-23T00:00:00Z', payments: pays({ mayStillCharge: false, newPlanBlocked: null }) }));
    expect(v.title).toBe('Free plan');
    expect(rows(v)).toHaveProperty('Your Pro plan', 'Ended 23 December 2026');
  });
});

describe('the trial or Free beside an old or a chosen plan', () => {
  it('old-1: on a trial', () => {
    const v = view(trialing(), { trial });
    expect(v).toMatchObject({ title: 'Free trial', chip: { tone: 'neutral', label: '9 days left' }, choose: 'later' });
    expect(rows(v)).toEqual({ Until: '2 January 2027', Clients: 'Up to 15, every feature' });
    expect(v.oldPlan).toEqual({ title: 'Your old Pro plan', message: null,
      text: 'This plan ended on 23 December 2026. Razorpay may still try your card for it. Your free trial stays as it is.' });
    expect(texts(v)?.[1]).toBe('Your free trial stays as it is.');
  });
  it('old-2: on Free after the trial; no end date known leaves the first sentence out', () => {
    const v = view(over({}, { status: 'free', trialEndsAt: '2026-12-20T09:00:00Z' }), { trial: { kind: 'ended' } });
    expect(rows(v)).toEqual({ Clients: 'Up to 5', 'Your free trial': 'Ended 20 December 2026' });
    expect(v.oldPlan?.text).toBe('This plan ended on 23 December 2026. Razorpay may still try your card for it.');
    expect(texts(v)?.[1]).toBe('You stay on the Free plan.');
    expect(view(trialing({ endedPlan: null }), { trial }).oldPlan?.text).toBe('Razorpay may still try your card for it. Your free trial stays as it is.');
  });
  it('old-*, after the answer: waiting and failed in the old plan card, then a row in the plan card', () => {
    expect(view(trialing({ cancelRequest: 'open' }), { trial })).toMatchObject({ message: null, question: null, oldPlan: { message: { tone: 'waiting' } } });
    expect(view(trialing({ cancelRequest: 'failed' }), { trial })).toMatchObject({ message: null, question: { kind: 'stop' }, oldPlan: { message: { tone: 'failed' } } });
    const v = view(trialing({ cancelRequest: 'confirmed', mayStillCharge: false, newPlanBlocked: null, paymentsStoppedAt: '2026-12-26T08:00:00Z' }), { trial });
    expect(v).toMatchObject({ oldPlan: null, choose: 'picker', stopped: { title: 'Your old Pro plan', fact: 'Old Pro plan payments' } });
    expect(rows(v)['Old Pro plan payments']).toBe('Stopped 26 December 2026');
  });
  it('cancel-10: Solo chosen in the trial, first payment at its end', () => {
    const v = view(trialing({ newPlanBlocked: 'subscription_pending', endedPlan: null, subscriptionPlan: { tier: 'solo', interval: 'month' } }, { active: 9 }), { trial });
    expect(rows(v)).toEqual({ Then: 'Solo, $29 a month', 'First payment': '2 January 2027' });
    expect(v.question?.title).toBe('Cancel your Solo plan?');
    expect(texts(v)).toEqual([
      'You haven’t paid anything, and you won’t be charged.', 'Your free trial still runs until **2 January 2027**, with every feature.',
      '! Then you move to the Free plan, with up to 5 clients. You have 9, so you choose who stays active. The others are paused.', 'Nothing is deleted.',
    ]);
  });
  it('a chosen plan that is charged at once: no first payment date and no "you haven’t paid"', () => {
    const v = view(trialing({ newPlanBlocked: 'subscription_pending' }), { trial });
    expect(rows(v)).toEqual({ Then: 'Pro, $39 a month' });
    expect(texts(v)?.[0]).toBe('No more payments after today.');
  });
});

describe('what the page must never say', () => {
  const every = [bill(), bill({ status: 'past_due' }), bill({ status: 'cancelled' }), over(), over({}, { status: 'free' }), trialing()];
  it('payments not known: no button, no picker, nothing about charging or stopping', () => {
    for (const b of every) {
      const v = view({ ...b, payments: null }, { trial });
      expect(v).toMatchObject({ question: null, choose: null, stopped: null, oldPlan: null, message: null });
      expect(JSON.stringify([v.facts, v.chip])).not.toMatch(/Stopped|None|Next payment|Active/);
    }
  });
  it('cancel switched off: no button; checkout switched off: nothing about buying', () => {
    for (const b of every) {
      expect(view(b, { trial, switches: { checkout: true, cancel: false } }).question).toBeNull();
      expect(view(b, { trial, switches: { checkout: false, cancel: true } }).choose).toBeNull();
    }
  });
  it('a comped account with an old subscription can still stop it', () => {
    expect(view(over({}, { status: 'comped' }))).toMatchObject({ question: { kind: 'stop' }, oldPlan: { title: 'Your old Pro plan' } });
  });
  it('an old plan whose name is not known', () => {
    const v = view(trialing({ subscriptionPlan: null }), { trial });
    expect(v.oldPlan?.title).toBe('Your old plan');
    expect(texts(v)?.[0]).toBe(WORDS.tellRazorpay(null));
  });
});

describe('choosing a plan', () => {
  const words = { version: 'words-2', sentence: 'Test: {plan}, each {period}, {price}.' };
  const free = (checkout: OwnerPayments['checkout'], blocked: string | null = null, more: Partial<PlanViewInput> = {}) =>
    view(over({ newPlanBlocked: blocked, mayStillCharge: false, endedPlan: null, checkout }, { status: 'free' }), more).choose;
  it('renew-1: the list when plans are sold here and there are words to agree to', () => {
    expect(free({ countrySupported: true, consent: words })).toBe('picker');
  });
  it('renew-10: not sold in this country, also when old payments still have to stop', () => {
    expect(free({ countrySupported: false, consent: words })).toBe('country');
    expect(free({ countrySupported: false, consent: null }, 'old_plan_not_ended')).toBe('country');
  });
  it('no words, words without their blanks, or not known: nothing can be bought, and the page says so', () => {
    expect(free({ countrySupported: true, consent: null })).toBe('noWords');
    expect(free({ countrySupported: true, consent: { version: 'v', sentence: 'Test words only.' } })).toBe('noWords');
    expect(free(null)).toBe('noWords');
  });
  it('checkout switched off: nothing about buying at all', () => {
    for (const c of [null, { countrySupported: false, consent: null }, { countrySupported: true, consent: words }]) {
      expect(free(c, null, { switches: { checkout: false, cancel: true } })).toBeNull();
    }
  });
  it('the trial just ended and the first payment is not in: cancelling moves the coach to Free, and says who gets paused', () => {
    const v = view(trialing({ newPlanBlocked: 'subscription_pending', endedPlan: null, subscriptionPlan: { tier: 'solo', interval: 'month' } }, { active: 18 }), { trial: { kind: 'none' } });
    expect(texts(v)).toEqual(['No more payments after today.', `! You move to the Free plan, with up to 5 clients. ${DIALOG_FREE}`, 'Nothing is deleted.']);
  });
});
