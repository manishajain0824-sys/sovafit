import { describe, expect, it } from 'vitest';
import type { BillingStatus, TrialState } from '@caltracker/shared';
import { subscriptionView } from './subscription-view';

const view = (status: BillingStatus, state: TrialState = { kind: 'none' }) =>
  subscriptionView({ status, state, freeLimit: 5, trialClientLimit: 15, longDate: (iso) => iso.slice(0, 10) });

describe('subscriptionView', () => {
  it.each([
    ['trialing', true, 'Free trial: every feature'],
    ['free', true, 'Free plan: up to 5 clients.'],
    ['active', false, 'Your plan is active'],
    ['past_due', false, 'did not go through'],
    ['lapsed', true, 'Your plan has ended'],
    ['cancelled', true, 'Your plan has ended'],
    ['comped', false, 'free of charge'],
  ] as const)('%s: picker %s', (status, canChoose, text) => {
    const v = view(status);
    expect(v.canChoose).toBe(canChoose);
    expect(v.summary).toContain(text);
  });
  it('a trialing or free workspace with no trial clock still gets the picker', () => {
    expect(view('trialing', { kind: 'none' }).canChoose).toBe(true);
    expect(view('free', { kind: 'none' }).canChoose).toBe(true);
  });
  it('names the trial end and the ended trial', () => {
    expect(view('trialing', { kind: 'trial', daysLeft: 3, endsAt: '2026-12-30T00:00:00Z' }).summary).toContain('until 2026-12-30');
    expect(view('free', { kind: 'ended' }).summary).toContain('free trial has ended');
  });
});
