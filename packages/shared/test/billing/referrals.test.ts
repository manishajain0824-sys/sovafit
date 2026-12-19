import { describe, expect, it } from 'vitest';
import {
  attachVerdict,
  creditAmountMinor,
  creditDays,
  canClaimCredit,
  codeStillAccepted,
  creditExpiresAt,
  creditState,
  grantVerdict,
  isFullPricePayment,
  linkStillValid,
  normaliseReferralCode,
  referredQualification,
  selfReferralVerdict,
  type ReferralCredit,
  type ReferralIdentity,
} from '../../src/billing/referrals';
import { payment, QUALIFICATION_CASES } from './referral-cases';

const at = (s: string) => new Date(s);

describe('normaliseReferralCode', () => {
  it('trims, upper-cases and drops spaces and dashes', () => {
    expect(normaliseReferralCode('  abcd-2345 ')).toBe('ABCD2345');
    expect(normaliseReferralCode('ab cd 23 45')).toBe('ABCD2345');
  });
  it('refuses wrong lengths and the look-alike characters 0, O, 1 and I', () => {
    for (const bad of ['', 'ABCD234', 'ABCD23456', 'ABCD2340', 'ABCD234O', 'ABCD2341', 'ABCD234I', 'ABCD_345']) {
      expect(normaliseReferralCode(bad)).toBeNull();
    }
  });
});

describe('time windows', () => {
  it('accepts a typed code up to 7 days after sign-up', () => {
    expect(codeStillAccepted('2027-01-01T00:00:00Z', at('2027-01-08T00:00:00Z'))).toBe(true);
    expect(codeStillAccepted('2027-01-01T00:00:00Z', at('2027-01-08T00:00:01Z'))).toBe(false);
  });
  it('keeps an invite link for 30 days', () => {
    expect(linkStillValid('2027-01-01T00:00:00Z', at('2027-01-31T00:00:00Z'))).toBe(true);
    expect(linkStillValid('2027-01-01T00:00:00Z', at('2027-01-31T00:00:01Z'))).toBe(false);
  });
  it('refuses an unreadable time', () => {
    expect(codeStillAccepted('nope', at('2027-01-01T00:00:00Z'))).toBe(false);
    expect(linkStillValid('nope', at('2027-01-01T00:00:00Z'))).toBe(false);
  });
});

describe('attachVerdict', () => {
  const ok = { workspaceId: 'b', isTest: false, comped: false };
  const referrer = { ...ok, workspaceId: 'a' };
  it('allows a new pair', () => expect(attachVerdict(referrer, ok, [])).toBe('ok'));
  it('refuses your own code', () => expect(attachVerdict(referrer, referrer, [])).toBe('self'));
  it('refuses a coach who already has a referrer', () => {
    expect(attachVerdict(referrer, ok, [{ referrer: 'z', referred: 'b' }])).toBe('already_referred');
  });
  it('blocks two coaches inviting each other', () => {
    expect(attachVerdict(referrer, ok, [{ referrer: 'b', referred: 'a' }])).toBe('mutual');
  });
  it('blocks a chain that loops back', () => {
    expect(attachVerdict(referrer, ok, [{ referrer: 'b', referred: 'c' }, { referrer: 'c', referred: 'a' }])).toBe('mutual');
  });
  it('refuses test and comped workspaces on either side', () => {
    expect(attachVerdict({ ...referrer, isTest: true }, ok, [])).toBe('not_allowed');
    expect(attachVerdict({ ...referrer, comped: true }, ok, [])).toBe('not_allowed');
    expect(attachVerdict(referrer, { ...ok, isTest: true }, [])).toBe('not_allowed');
    expect(attachVerdict(referrer, { ...ok, comped: true }, [])).toBe('not_allowed');
  });
});

describe('isFullPricePayment', () => {
  const p = payment({ id: 'p', capturedAt: '2027-01-01T00:00:00Z' });
  it('is the list amount with no promo', () => expect(isFullPricePayment(p)).toBe(true));
  it('is not a promo or a different amount', () => {
    expect(isFullPricePayment({ ...p, promoCode: 'X' })).toBe(false);
    expect(isFullPricePayment({ ...p, amountMinor: p.listAmountMinor - 1 })).toBe(false);
    expect(isFullPricePayment({ ...p, amountMinor: 0, listAmountMinor: 0 })).toBe(false);
  });
});

describe('referredQualification', () => {
  it.each(QUALIFICATION_CASES)('$name', ({ payments, status, now, expected }) => {
    expect(referredQualification(payments, status, at(now))).toEqual(expected);
  });
});

describe('grantVerdict', () => {
  const coach = { isPartner: false, isTest: false, comped: false };
  const earned = (n: number): ReferralCredit[] =>
    Array.from({ length: n }, () => ({ source: 'referral', status: 'applied', earnedAt: '2027-01-01T00:00:00Z' }));
  it('grants under the cap, whether or not the referrer is paying today', () => {
    expect(grantVerdict(coach, earned(2))).toBe('grant');
  });
  it('stops at 3 for ever, counting pending, applied and expired months', () => {
    expect(grantVerdict(coach, [...earned(1), { ...earned(1)[0]!, status: 'pending' }, { ...earned(1)[0]!, status: 'expired' }])).toBe('cap_reached');
  });
  it('does not count void or hand-given months', () => {
    expect(grantVerdict(coach, [...earned(2), { ...earned(1)[0]!, status: 'void' }, { ...earned(1)[0]!, source: 'admin' }])).toBe('grant');
  });
  it('gives partner, test and comped coaches nothing', () => {
    for (const k of ['isPartner', 'isTest', 'comped'] as const) {
      expect(grantVerdict({ ...coach, [k]: true }, [])).toBe('not_eligible');
    }
  });
});

describe('earned months', () => {
  const credit: ReferralCredit = { source: 'referral', status: 'pending', earnedAt: '2027-01-01T00:00:00Z' };
  it('expires 90 days after it was earned', () => {
    expect(creditExpiresAt(credit.earnedAt)).toBe('2027-04-01T00:00:00.000Z');
    expect(creditState(credit, at('2027-03-31T23:59:59Z'))).toBe('pending');
    expect(creditState(credit, at('2027-04-01T00:00:00Z'))).toBe('expired');
  });
  it('treats an unreadable earned date as expired', () => {
    const now = at('2027-02-01T00:00:00Z');
    const bad = { ...credit, earnedAt: 'nope' };
    expect(creditExpiresAt(bad.earnedAt)).toBeNull();
    expect(creditState(bad, now)).toBe('expired');
    expect(canClaimCredit(bad, 'active', now)).toBe('expired');
  });
  it('leaves applied, void and expired months alone', () => {
    for (const status of ['applied', 'void', 'expired'] as const) {
      expect(creditState({ ...credit, status }, at('2030-01-01T00:00:00Z'))).toBe(status);
    }
  });
  it('can be claimed only by a paying referrer before it expires', () => {
    const now = at('2027-02-01T00:00:00Z');
    expect(canClaimCredit(credit, 'active', now)).toBe('ok');
    for (const status of ['trialing', 'free', 'past_due', 'lapsed', 'cancelled', 'comped'] as const) {
      expect(canClaimCredit(credit, status, now)).toBe('not_paying');
    }
    expect(canClaimCredit(credit, 'active', at('2027-04-01T00:00:00Z'))).toBe('expired');
    expect(canClaimCredit({ ...credit, status: 'applied' }, 'active', now)).toBe('not_pending');
  });
});

describe('selfReferralVerdict', () => {
  const a: ReferralIdentity = { ownerUserId: 'u1', email: 'a@gmail.com', payerEmail: 'pa@gmail.com', phoneHash: 'h1', upiVpa: 'a@upi', cardTokenHash: 't1', card: 'visa:1111:IN', signupIp: '1.1.1.1' };
  const b: ReferralIdentity = { ownerUserId: 'u2', email: 'b@gmail.com', payerEmail: 'pb@gmail.com', phoneHash: 'h2', upiVpa: 'b@upi', cardTokenHash: 't2', card: 'visa:2222:IN', signupIp: '2.2.2.2' };
  it('passes two different people', () => expect(selfReferralVerdict(a, b)).toBe('ok'));
  it.each(['ownerUserId', 'email', 'payerEmail', 'phoneHash', 'upiVpa', 'cardTokenHash'] as const)('voids a shared %s', (k) => {
    expect(selfReferralVerdict(a, { ...b, [k]: a[k] })).toBe('void');
  });
  it('matches emails and UPI ids in any case, and across sign-up and payer email', () => {
    expect(selfReferralVerdict(a, { ...b, email: ' A@Gmail.com ' })).toBe('void');
    expect(selfReferralVerdict(a, { ...b, upiVpa: 'A@UPI' })).toBe('void');
    expect(selfReferralVerdict(a, { ...b, payerEmail: a.email })).toBe('void');
  });
  it('only flags a same-looking card, IP or throwaway email', () => {
    expect(selfReferralVerdict(a, { ...b, card: 'visa:1111:IN' })).toBe('flag');
    expect(selfReferralVerdict(a, { ...b, signupIp: '1.1.1.1' })).toBe('flag');
    expect(selfReferralVerdict(a, { ...b, email: 'x@mailinator.com' })).toBe('flag');
  });
  it('never matches on missing facts', () => {
    const none: ReferralIdentity = { ownerUserId: 'u9', email: 'n@gmail.com' };
    expect(selfReferralVerdict({ ownerUserId: 'u8', email: 'm@gmail.com' }, none)).toBe('ok');
  });
});

describe('creditAmountMinor and creditDays (D8: a cheaper invited plan gives fewer days)', () => {
  const usd = (referrerMonthlyMinor: number, referredMonthlyMinor: number) => ({ referrerMonthlyMinor, referrerCurrency: 'USD' as const, referredMonthlyMinor, referredCurrency: 'USD' as const, usdInr: 83 });
  it('is the lower of the two monthly prices', () => {
    expect(creditAmountMinor(usd(4900, 2900))).toBe(2900);
    expect(creditAmountMinor(usd(2900, 4900))).toBe(2900);
  });
  it('converts the invited price into the referrer currency at the locked rate, rounding down', () => {
    // India Solo 149900 paise ex-GST is 1499.00 INR = 18.06 USD at 83: a USD Studio coach gets 18.06, not 49.
    expect(creditAmountMinor({ referrerMonthlyMinor: 4900, referrerCurrency: 'USD', referredMonthlyMinor: 149900, referredCurrency: 'INR', usdInr: 83 })).toBe(1806);
    // And the other way round: USD 29 is 2407 INR.
    expect(creditAmountMinor({ referrerMonthlyMinor: 299900, referrerCurrency: 'INR', referredMonthlyMinor: 2900, referredCurrency: 'USD', usdInr: 83 })).toBe(240700);
  });
  it('refuses a rate that is not positive', () => {
    expect(() => creditAmountMinor({ ...usd(4900, 2900), usdInr: 0 })).toThrow();
  });
  it('gives a full 30 days when the invited plan costs the same or more', () => {
    expect(creditDays(2900, 2900)).toBe(30);
    expect(creditDays(4900, 4900)).toBe(30);
  });
  it('gives fewer days when the credit is smaller than the referrer price, rounding down', () => {
    expect(creditDays(1806, 4900)).toBe(11);
    expect(creditDays(1, 4900)).toBe(0);
  });
  it('never gives more than 30 days, and none for a bad price', () => {
    expect(creditDays(9900, 4900)).toBe(30);
    expect(creditDays(2900, 0)).toBe(0);
    expect(creditDays(0, 2900)).toBe(0);
  });
  it('closes the cross-market farm: three India Solo aliases cannot pay a USD Studio coach more than they spend', () => {
    const per = creditDays(creditAmountMinor({ referrerMonthlyMinor: 4900, referrerCurrency: 'USD', referredMonthlyMinor: 149900, referredCurrency: 'INR', usdInr: 83 }), 4900);
    expect(per).toBeLessThan(30);
  });
});
