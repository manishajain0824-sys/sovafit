import { describe, expect, it } from 'vitest';
import { isDisposableEmail } from '../../src/billing/disposable-domains';
import { trialState } from '../../src/billing/trial';

describe('isDisposableEmail', () => {
  it('blocks known throwaway domains and their subdomains, any case', () => {
    expect(isDisposableEmail('a@mailinator.com')).toBe(true);
    expect(isDisposableEmail('a@sub.Mailinator.COM')).toBe(true);
    expect(isDisposableEmail('x@guerrillamail.com')).toBe(true);
    expect(isDisposableEmail('x@10minutemail.com')).toBe(true);
  });
  it('allows ordinary addresses', () => {
    expect(isDisposableEmail('coach@gmail.com')).toBe(false);
    expect(isDisposableEmail('me@fitstudio.in')).toBe(false);
    expect(isDisposableEmail('not-an-email')).toBe(false);
  });
});

describe('trialState', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
  const DAY = 86_400_000;

  it('is none while billing is off', () => {
    expect(trialState({ billingEnabled: false, status: 'trialing', trialEndsAt: at(10 * DAY) }, now)).toEqual({ kind: 'none' });
  });
  it('counts whole days left, at least 1 while the trial runs', () => {
    expect(trialState({ billingEnabled: true, status: 'trialing', trialEndsAt: at(30 * DAY) }, now)).toEqual({ kind: 'trial', daysLeft: 30, endsAt: at(30 * DAY) });
    expect(trialState({ billingEnabled: true, status: 'trialing', trialEndsAt: at(29 * DAY + 1) }, now)).toMatchObject({ daysLeft: 30 });
    expect(trialState({ billingEnabled: true, status: 'trialing', trialEndsAt: at(3_600_000) }, now)).toMatchObject({ kind: 'trial', daysLeft: 1 });
  });
  it('is ended once the trial is over (status moved to free, or not yet)', () => {
    expect(trialState({ billingEnabled: true, status: 'free', trialEndsAt: at(-DAY) }, now)).toEqual({ kind: 'ended' });
    expect(trialState({ billingEnabled: true, status: 'trialing', trialEndsAt: at(-1) }, now)).toEqual({ kind: 'ended' });
  });
  it('is none without a trial end date (admin-made workspaces before launch), or for other statuses', () => {
    expect(trialState({ billingEnabled: true, status: 'trialing', trialEndsAt: null }, now)).toEqual({ kind: 'none' });
    expect(trialState({ billingEnabled: true, status: 'comped', trialEndsAt: at(DAY) }, now)).toEqual({ kind: 'none' });
    expect(trialState({ billingEnabled: true, status: 'active', trialEndsAt: at(-DAY) }, now)).toEqual({ kind: 'none' });
    expect(trialState({ billingEnabled: true, status: null, trialEndsAt: null }, now)).toEqual({ kind: 'none' });
    expect(trialState({ billingEnabled: true, status: 'trialing', trialEndsAt: 'not a date' }, now)).toEqual({ kind: 'none' });
  });
  it('says nothing during the 48 h grace of a plan that is starting, then "ended"', () => {
    const input = { billingEnabled: true, status: 'trialing' as const, trialEndsAt: at(-DAY), planStarting: true };
    expect(trialState(input, now)).toEqual({ kind: 'none' });
    expect(trialState({ ...input, trialEndsAt: at(-3 * DAY) }, now)).toEqual({ kind: 'ended' });
    expect(trialState({ ...input, planStarting: false }, now)).toEqual({ kind: 'ended' });
  });
});
