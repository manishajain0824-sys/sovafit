import { describe, expect, it } from 'vitest';
import { offerFor } from './offer';

// The step before paying, one test per approved picture (24 Dec 2026). The words are test words: the approved ones are not
// in the code.
const NOW = Date.parse('2026-12-24T09:00:00Z');
const words = { version: 'words-2', sentence: 'Test: {plan}, each {period}, {price}.' };
const offer = (o: Partial<Parameters<typeof offerFor>[0]> = {}) => offerFor({ tier: 'pro', interval: 'monthly', market: 'usd', words, trialEndsAt: null, now: NOW, ...o });
const rows = (o: ReturnType<typeof offer>) => Object.fromEntries(o!.facts.map((f) => [f.label, f.value]));

describe('offerFor', () => {
  it('renew-2: monthly', () => {
    const o = offer();
    expect(o).toMatchObject({ title: 'Pro, monthly', sentence: 'Test: Pro, each month, **$39**.', onTrial: false,
      consent: { version: 'words-2', amountMinor: 3900, currency: 'USD', firstPaymentAt: null },
      note: 'You can cancel any time in Settings › Subscription. You keep the plan to the end of the time you paid for.' });
    expect(rows(o)).toEqual({ Clients: 'Up to 30', 'You pay today': '$39', 'Next payment': '$39 on 24 January 2027' });
  });
  it('renew-5: yearly, with the reminder', () => {
    const o = offer({ interval: 'yearly' });
    expect(o).toMatchObject({ title: 'Pro, yearly', sentence: 'Test: Pro, each year, **$390**.', consent: { amountMinor: 39000 },
      note: 'We’ll email you 7 days before each yearly payment. You can cancel any time in Settings › Subscription.' });
    expect(rows(o)).toEqual({ Clients: 'Up to 30', 'You pay today': '$390', 'Next payment': '$390 on 24 December 2027' });
  });
  it('renew-6: rupees, and the bank only above ₹15,000', () => {
    const o = offer({ tier: 'studio', interval: 'yearly', market: 'inr' });
    expect(rows(o)).toEqual({ Clients: 'Up to 50', 'You pay today': '₹24,990', 'Next payment': '₹24,990 on 24 December 2027' });
    expect(o).toMatchObject({ consent: { amountMinor: 2499000, currency: 'INR' },
      note: 'We’ll email you 7 days before each yearly payment. Your bank may also ask you to approve it. You can cancel any time in Settings › Subscription.' });
    expect(offer({ tier: 'solo', interval: 'yearly', market: 'inr' })!.note).not.toContain('bank');
    expect(offer({ tier: 'studio', interval: 'yearly' })!.note).not.toContain('bank');
  });
  it('renew-7: Solo on the free trial: nothing today, first payment when it ends', () => {
    const o = offer({ tier: 'solo', trialEndsAt: '2027-01-02T09:00:00Z' });
    expect(rows(o)).toEqual({ Clients: 'Up to 15', 'You pay today': 'Nothing', 'First payment': '$29 on 2 January 2027' });
    expect(o).toMatchObject({ onTrial: true, consent: { firstPaymentAt: '2027-01-02T09:00:00Z' }, note: 'Razorpay checks your card today. You can cancel any time in Settings › Subscription.' });
  });
  it('Pro on the trial, or Solo in its last 10 minutes, is paid today', () => {
    expect(rows(offer({ trialEndsAt: '2027-01-02T09:00:00Z' }))['You pay today']).toBe('$39');
    expect(rows(offer({ tier: 'solo', trialEndsAt: '2026-12-24T09:10:00Z' }))['You pay today']).toBe('$29');
  });
  it('the first payment the server names wins over this device’s clock', () => {
    const solo = { tier: 'solo', trialEndsAt: '2027-01-02T09:00:00Z' } as const;
    const today = offer({ ...solo, firstPaymentAt: null });
    expect(rows(today)['You pay today']).toBe('$29');
    expect(today).toMatchObject({ onTrial: false, consent: { firstPaymentAt: null } });
    const later = offer({ ...solo, now: Date.parse('2027-01-02T08:55:00Z'), firstPaymentAt: '2027-01-02T09:00:00Z' });
    expect(rows(later)).toMatchObject({ 'You pay today': 'Nothing', 'First payment': '$29 on 2 January 2027' });
  });
  it('words without their blanks: nothing to agree to', () => {
    expect(offer({ words: { version: 'v', sentence: 'Test words only.' } })).toBeNull();
  });
});
