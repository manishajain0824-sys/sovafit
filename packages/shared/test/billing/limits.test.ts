import { describe, expect, it } from 'vitest';
import {
  billingBanner,
  billingRefusal,
  clientLimitMessage,
  isRateLimited,
  limitFromDetail,
  parseBillingState,
  seatsLeft,
  type BillingState,
} from '../../src';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-01T12:00:00Z');

const state = (over: Partial<BillingState> = {}): BillingState => ({
  enforced: true,
  clientsLockedOut: false,
  enabled: true,
  isOwner: true,
  status: 'trialing',
  tier: 'free',
  interval: null,
  cancelAtPeriodEnd: false,
  limit: 15,
  active: 3,
  paused: 0,
  openInvites: 1,
  seatsInUse: 4,
  trialEndsAt: null,
  currentPeriodEnd: null,
  choiceFree: true,
  nextChoiceAt: null,
  payments: null,
  ...over,
});

describe('billingRefusal', () => {
  it('names the three billing refusals (PT429 with the keyword as message)', () => {
    expect(billingRefusal({ code: 'PT429', message: 'client_limit' })).toBe('client_limit');
    expect(billingRefusal({ code: 'PT429', message: 'client_paused' })).toBe('client_paused');
    expect(billingRefusal({ code: 'PT429', message: 'active_choice_wait' })).toBe('active_choice_wait');
  });
  it('knows the phone-side hint too', () => {
    expect(billingRefusal({ code: 'PT429', message: 'x', hint: 'client_paused' })).toBe('client_paused');
  });
  it('is null for anything else', () => {
    expect(billingRefusal({ code: 'PT429', message: 'rate_limited' })).toBeNull();
    expect(billingRefusal({ code: '42501', message: 'client_limit' })).toBeNull();
    expect(billingRefusal(null)).toBeNull();
    expect(billingRefusal(undefined)).toBeNull();
  });
});

describe('isRateLimited', () => {
  it('no longer claims billing refusals (they share PT429)', () => {
    expect(isRateLimited({ code: 'PT429', message: 'client_limit' })).toBe(false);
    expect(isRateLimited({ code: 'PT429', message: 'client_paused' })).toBe(false);
    expect(isRateLimited({ code: 'PT429', message: 'active_choice_wait' })).toBe(false);
  });
  it('still claims the per-user rate limit', () => {
    expect(isRateLimited({ code: 'PT429', message: 'rate_limited' })).toBe(true);
    expect(isRateLimited({ code: 'P0429', message: 'whatever' })).toBe(true);
  });
});

describe('client limit wording', () => {
  it('reads the number from the database detail', () => {
    expect(limitFromDetail('This workspace can have at most 15 active clients and open invites.')).toBe(15);
    expect(limitFromDetail('nothing here')).toBeNull();
    expect(limitFromDetail(undefined)).toBeNull();
  });
  it('says what to do, in plain words', () => {
    expect(clientLimitMessage(15)).toBe('Your plan allows 15 clients. Upgrade, remove a client or cancel an invite to free a seat.');
    expect(clientLimitMessage(null)).toBe("You've reached your plan's client limit. Upgrade, remove a client or cancel an invite to free a seat.");
  });
});

describe('seatsLeft', () => {
  it('is limit minus seats in use, never below 0; null when unlimited', () => {
    expect(seatsLeft(state())).toBe(11);
    expect(seatsLeft(state({ seatsInUse: 20 }))).toBe(0);
    expect(seatsLeft(state({ limit: null }))).toBeNull();
  });
  it('is null while billing is not enforced (nothing is limited)', () => {
    expect(seatsLeft(state({ enforced: false }))).toBeNull();
  });
});

describe('billingBanner', () => {
  it('shows nothing while billing is not enforced', () => {
    expect(billingBanner(state({ enforced: false, paused: 3 }), NOW)).toBeNull();
  });
  it('shows nothing for comped (unlimited) workspaces', () => {
    expect(billingBanner(state({ status: 'comped', limit: null }), NOW)).toBeNull();
  });
  it('paused clients first', () => {
    const b = billingBanner(state({ paused: 3, status: 'lapsed', trialEndsAt: new Date(NOW + 3 * DAY).toISOString() }), NOW);
    expect(b).toEqual({
      kind: 'paused',
      tone: 'warning',
      title: '3 clients are paused.',
      body: "They can't use the app until they're active again. Nothing is deleted.",
      action: { label: "Upgrade or choose who's active", href: '/clients/choose-active' },
    });
    expect(billingBanner(state({ paused: 1 }), NOW)?.title).toBe('1 client is paused.');
  });
  it('subscription ended (lapsed) next', () => {
    expect(billingBanner(state({ status: 'lapsed', limit: 5 }), NOW)).toEqual({
      kind: 'lapsed',
      tone: 'info',
      title: "Your subscription has ended. You're on Free (5 clients).",
      body: 'All your data is kept.',
      action: { label: 'Choose a plan', href: '/subscription' },
    });
  });
  it('an old plan may still charge: never offers a new one', () => {
    const payments = (mayStillCharge: boolean, newPlanBlocked: string | null) => ({ payments: { cancelRequest: 'none' as const, cancelRequestedAt: null, paymentsStoppedAt: null,
      mayStillCharge, newPlanBlocked, endedPlan: null, cancelledOn: null, subscriptionPlan: null, checkout: null } });
    const label = (o: Partial<BillingState>) => billingBanner(state({ limit: 5, ...o }), NOW)?.action.label;
    expect(label({ status: 'lapsed', ...payments(true, 'old_plan_not_ended') })).toBe('Subscription');
    expect(label({ status: 'lapsed', ...payments(false, 'old_plan_not_ended') })).toBe('Subscription');
    expect(label({ status: 'lapsed', ...payments(false, null) })).toBe('Choose a plan');
    expect(label({ status: 'lapsed', paused: 2, ...payments(true, 'old_plan_not_ended') })).toBe("Choose who's active");
  });
  it('trial days left only in the last 14 days', () => {
    expect(billingBanner(state({ trialEndsAt: new Date(NOW + 20 * DAY).toISOString() }), NOW)).toBeNull();
    expect(billingBanner(state({ trialEndsAt: new Date(NOW + 12 * DAY - 1000).toISOString() }), NOW)).toEqual({
      kind: 'trial',
      tone: 'info',
      title: '12 days left in your free trial.',
      body: 'Your clients and programs stay whatever you choose.',
      action: { label: 'Choose a plan', href: '/subscription' },
    });
    expect(billingBanner(state({ trialEndsAt: new Date(NOW + 5 * 60 * 1000).toISOString() }), NOW)?.title).toBe(
      'Your free trial ends today.',
    );
    expect(billingBanner(state({ trialEndsAt: new Date(NOW + 1.5 * DAY).toISOString() }), NOW)?.title).toBe(
      '2 days left in your free trial.',
    );
  });
  it('no trial banner once the trial has ended or without an end date', () => {
    expect(billingBanner(state({ trialEndsAt: new Date(NOW - DAY).toISOString() }), NOW)).toBeNull();
    expect(billingBanner(state({ trialEndsAt: null }), NOW)).toBeNull();
    expect(billingBanner(state({ status: 'active', trialEndsAt: new Date(NOW + DAY).toISOString() }), NOW)).toBeNull();
  });
});

describe('billingBanner: payment failed and a paid-up cancellation', () => {
  it('payment failed beats everything', () => {
    expect(billingBanner(state({ status: 'past_due', paused: 2 }), NOW)?.kind).toBe('payment_failed');
  });
  it('a cancelled subscription still inside its paid period shows nothing', () => {
    expect(billingBanner(state({ status: 'cancelled', currentPeriodEnd: new Date(NOW + 5 * DAY).toISOString() }), NOW)).toBeNull();
    expect(billingBanner(state({ status: 'cancelled', limit: 5, currentPeriodEnd: new Date(NOW - DAY).toISOString() }), NOW)?.kind).toBe('lapsed');
  });
});

describe('parseBillingState', () => {
  it('reads my_billing', () => {
    expect(parseBillingState({ enforced: true, status: 'free', tier: 'free', limit: 5, active: 5, paused: 2,
      open_invites: 0, seats_in_use: 5, trial_ends_at: null, current_period_end: null, choice_free: false,
      next_choice_at: '2026-12-29T00:00:00Z' })).toEqual({ enforced: true, clientsLockedOut: false, enabled: false, isOwner: false, status: 'free', tier: 'free', interval: null, cancelAtPeriodEnd: false, limit: 5,
      active: 5, paused: 2, openInvites: 0, seatsInUse: 5, trialEndsAt: null, currentPeriodEnd: null, choiceFree: false,
      nextChoiceAt: '2026-12-29T00:00:00Z', payments: null });
  });
  it('reads how the plan is paid and whether it stops at the end of the paid time', () => {
    const read = (over: object) => parseBillingState({ enforced: true, status: 'active', tier: 'pro', limit: 30, active: 1, paused: 0, open_invites: 0, seats_in_use: 1, ...over });
    expect(read({ interval: 'month' })).toMatchObject({ interval: 'month', cancelAtPeriodEnd: false });
    expect(read({ interval: 'year', cancel_at_period_end: true })).toMatchObject({ interval: 'year', cancelAtPeriodEnd: true });
    for (const interval of [undefined, null, 'week']) expect(read({ interval })?.interval).toBeNull();
  });
  it('null for anything unexpected', () => {
    expect(parseBillingState(null)).toBeNull();
    expect(parseBillingState({ enforced: 'yes' })).toBeNull();
    expect(parseBillingState({ enforced: true, status: 'weird', limit: 5, active: 1, paused: 0, open_invites: 0, seats_in_use: 1 })).toBeNull();
  });
});

describe('parseBillingState payments (the owner only)', () => {
  const raw = { enforced: true, status: 'lapsed', tier: 'free', limit: 5, active: 1, paused: 0, open_invites: 0, seats_in_use: 1 };
  const payments = { cancel_request: 'failed', cancel_requested_at: '2026-12-01T00:00:00Z', payments_stopped_at: null, may_still_charge: true, new_plan_blocked: 'old_plan_not_ended',
    ended_plan: { tier: 'pro', ended_at: '2026-12-23T00:00:00Z', reason: 'payments_failed' },
    cancelled_on: null, subscription_plan: { tier: 'pro', interval: 'year' } };
  it('reads them', () => {
    expect(parseBillingState({ ...raw, payments })?.payments).toEqual({
      cancelRequest: 'failed', cancelRequestedAt: '2026-12-01T00:00:00Z', paymentsStoppedAt: null, mayStillCharge: true, newPlanBlocked: 'old_plan_not_ended',
      endedPlan: { tier: 'pro', endedAt: '2026-12-23T00:00:00Z', reason: 'payments_failed' },
      cancelledOn: null, subscriptionPlan: { tier: 'pro', interval: 'year' }, checkout: null,
    });
  });
  it('the day the owner cancelled and the plan behind the button: null when unknown, never half a plan', () => {
    const read = (over: object) => parseBillingState({ ...raw, payments: { ...payments, ...over } })?.payments;
    expect(read({ cancelled_on: '2026-12-24T09:00:00Z' })?.cancelledOn).toBe('2026-12-24T09:00:00Z');
    expect(read({ cancelled_on: undefined })?.cancelledOn).toBeNull();
    for (const p of [undefined, null, 'pro', { tier: 'pro' }, { tier: 'free', interval: 'month' }, { tier: 'pro', interval: 'week' }]) {
      expect(read({ subscription_plan: p })?.subscriptionPlan).toBeNull();
    }
  });
  it('before a plan is offered: the country and the words; null when not known, no words without both parts', () => {
    const read = (v: unknown) => parseBillingState({ ...raw, payments: { ...payments, checkout: v } })?.payments?.checkout;
    const consent = { version: 'v1', sentence: 'Test words' };
    expect(read({ country_supported: true, consent })).toEqual({ countrySupported: true, consent });
    expect(read({ country_supported: false, consent: null })).toEqual({ countrySupported: false, consent: null });
    for (const c of [undefined, {}, { version: 'v1' }, { sentence: 'x' }, { version: '', sentence: 'x' }]) {
      expect(read({ country_supported: true, consent: c })).toEqual({ countrySupported: true, consent: null });
    }
    for (const v of [undefined, null, 'x', {}, { country_supported: 'yes', consent }]) expect(read(v)).toBeNull();
  });
  it('ended plan: null when unknown, and an unknown reason is no reason', () => {
    const ended = (v: unknown) => parseBillingState({ ...raw, payments: { ...payments, ended_plan: v } })?.payments?.endedPlan;
    for (const v of [undefined, null, 'x', {}, { tier: 'gold', ended_at: '2026-12-23T00:00:00Z' }, { tier: 'free', ended_at: '2026-12-23T00:00:00Z' }, { tier: 'pro' }]) expect(ended(v)).toBeNull();
    for (const reason of ['refunded', 'other']) expect(ended({ tier: 'solo', ended_at: '2026-12-23T00:00:00Z', reason })?.reason).toBe(reason);
    for (const reason of [undefined, null, 'weird']) expect(ended({ tier: 'solo', ended_at: '2026-12-23T00:00:00Z', reason })?.reason).toBeNull();
  });
  it('stopped at an unknown date is not the same as not known to be stopped', () => {
    const read = (over: object) => parseBillingState({ ...raw, payments: { ...payments, ...over } })?.payments;
    expect(read({ cancel_request: 'confirmed', may_still_charge: false })).toMatchObject({ cancelRequest: 'confirmed', paymentsStoppedAt: null, mayStillCharge: false });
    expect(read({ cancel_request: 'unconfirmed' })).toMatchObject({ cancelRequest: 'unconfirmed', paymentsStoppedAt: null, mayStillCharge: true });
  });
  it('is null for staff, for an older database and for anything it does not know: never "nothing to worry about"', () => {
    for (const p of [undefined, null, 'x', {}, { ...payments, cancel_request: 'weird' }, { ...payments, may_still_charge: undefined }]) {
      expect(parseBillingState({ ...raw, payments: p })?.payments).toBeNull();
    }
  });
});
