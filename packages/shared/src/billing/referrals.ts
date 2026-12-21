// Coach referrals: a coach earns one full free month when a coach they invited becomes a real, paying customer.
// The invited coach gets no bonus. Pure rules only: the database (a later PR) mirrors them.
import { instantMs } from '../awards/ladder';
import { isDisposableEmail } from './disposable-domains';
import type { IntervalCode } from './tax';
import type { BillingStatus } from './trial';

/** Months a coach can ever earn by inviting. Months an admin gives by hand don't count. */
export const REFERRAL_CREDIT_CAP = 3;
export const MONTHLY_PAYMENTS_TO_QUALIFY = 2;
export const GRANT_DELAY_DAYS = 14;
export const YEARLY_WAIT_DAYS = 45;
export const CREDIT_KEPT_DAYS = 90;
export const CODE_ENTRY_DAYS = 7;
export const LINK_VALID_DAYS = 30;

const DAY_MS = 86_400_000;
// 8 characters from A-Z and 2-9, leaving out the look-alikes O, 0, I and 1.
const CODE = /^[A-HJ-NP-Z2-9]{8}$/;

export function normaliseReferralCode(input: string): string | null {
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  return CODE.test(code) ? code : null;
}

const within = (from: string, days: number, now: Date): boolean => now.getTime() - instantMs(from) <= days * DAY_MS;

export const codeStillAccepted = (signedUpAt: string, now: Date): boolean => within(signedUpAt, CODE_ENTRY_DAYS, now);
export const linkStillValid = (openedAt: string, now: Date): boolean => within(openedAt, LINK_VALID_DAYS, now);

export type ReferralParty = { workspaceId: string; isTest: boolean; comped: boolean };
export type ReferralPair = { referrer: string; referred: string };
export type AttachVerdict = 'ok' | 'self' | 'already_referred' | 'mutual' | 'not_allowed';

/** May `referred` take `referrer`'s code? `existing` is every referral that could link the two. */
export function attachVerdict(referrer: ReferralParty, referred: ReferralParty, existing: ReferralPair[]): AttachVerdict {
  if (referrer.workspaceId === referred.workspaceId) return 'self';
  if (referrer.isTest || referrer.comped || referred.isTest || referred.comped) return 'not_allowed';
  if (existing.some((r) => r.referred === referred.workspaceId)) return 'already_referred';
  // Walk up from the referrer: meeting the new coach means the two (directly or in a chain) invite each other.
  const seen = new Set<string>();
  let current: string | undefined = referrer.workspaceId;
  while (current && !seen.has(current)) {
    seen.add(current);
    current = existing.find((r) => r.referred === current)?.referrer;
    if (current === referred.workspaceId) return 'mutual';
  }
  return 'ok';
}

export type ReferredPayment = {
  id: string;
  interval: IntervalCode;
  amountMinor: number;
  /** The list price of the tier at the time of the charge. */
  listAmountMinor: number;
  promoCode: string | null;
  capturedAt: string;
  /** A refund the customer asked for. Refunds our own system makes don't set this. */
  refundedByCustomer: boolean;
  dispute: 'open' | 'lost' | 'won' | null;
};

export const isFullPricePayment = (p: ReferredPayment): boolean =>
  p.listAmountMinor > 0 && p.amountMinor === p.listAmountMinor && p.promoCode === null;

export type ReferredQualification =
  | { kind: 'signed_up' }
  | { kind: 'paid_once' }
  | { kind: 'waiting'; eligibleAt: string; blocked: 'not_paying' | null }
  | { kind: 'qualified'; eligibleAt: string }
  | { kind: 'void'; reason: 'refund' | 'dispute' };

/**
 * Where an invited coach stands. Qualified: their 2nd full-price monthly payment plus 14 days, or a full-price yearly
 * payment plus 45 days, nothing refunded or disputed, and still paying. Only call this before the month is granted:
 * a later refund takes nothing back.
 */
export function referredQualification(payments: ReferredPayment[], status: BillingStatus, now: Date): ReferredQualification {
  if (payments.some((p) => p.refundedByCustomer)) return { kind: 'void', reason: 'refund' };
  if (payments.some((p) => p.dispute === 'open' || p.dispute === 'lost')) return { kind: 'void', reason: 'dispute' };

  const byId = new Map(payments.map((p) => [p.id, p]));
  const counted = [...byId.values()]
    .filter((p) => isFullPricePayment(p) && instantMs(p.capturedAt) <= now.getTime())
    .sort((a, b) => instantMs(a.capturedAt) - instantMs(b.capturedAt));
  if (counted.length === 0) return { kind: 'signed_up' };

  const second = counted.filter((p) => p.interval === 'monthly')[MONTHLY_PAYMENTS_TO_QUALIFY - 1];
  const yearly = counted.find((p) => p.interval === 'yearly');
  const routes = [
    ...(second ? [instantMs(second.capturedAt) + GRANT_DELAY_DAYS * DAY_MS] : []),
    ...(yearly ? [instantMs(yearly.capturedAt) + YEARLY_WAIT_DAYS * DAY_MS] : []),
  ];
  if (routes.length === 0) return { kind: 'paid_once' };

  const at = Math.min(...routes);
  const eligibleAt = new Date(at).toISOString();
  if (at > now.getTime()) return { kind: 'waiting', eligibleAt, blocked: null };
  if (status !== 'active') return { kind: 'waiting', eligibleAt, blocked: 'not_paying' };
  return { kind: 'qualified', eligibleAt };
}

export type ReferralCredit = {
  source: 'referral' | 'admin';
  status: 'pending' | 'applied' | 'void' | 'expired';
  earnedAt: string;
};

export type Referrer = { isPartner: boolean; isTest: boolean; comped: boolean };

/**
 * Does a qualified referral earn the referrer a month? Partner and influencer coaches are on a separate deal. A
 * referrer who isn't paying today still earns it: it waits (see canClaimCredit) and expires after 90 days.
 */
export function grantVerdict(referrer: Referrer, credits: ReferralCredit[]): 'grant' | 'cap_reached' | 'not_eligible' {
  if (referrer.isPartner || referrer.isTest || referrer.comped) return 'not_eligible';
  return countedReferralMonths(credits) >= REFERRAL_CREDIT_CAP ? 'cap_reached' : 'grant';
}

/**
 * Months that count toward the cap of 3: earned by inviting and not voided (pending, being used, used or lapsed: D3,
 * D4). Hand-given months never count. Takes plain strings so the coach site can pass the RPC rows (which add
 * 'claiming') straight in.
 */
export function countedReferralMonths(credits: readonly { source: string; status: string }[]): number {
  return credits.filter((c) => c.source === 'referral' && c.status !== 'void').length;
}

/** Null when `earnedAt` can't be read. */
export function creditExpiresAt(earnedAt: string): string | null {
  const at = instantMs(earnedAt) + CREDIT_KEPT_DAYS * DAY_MS;
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

export function creditState(c: ReferralCredit, now: Date): ReferralCredit['status'] {
  if (c.status !== 'pending') return c.status;
  const expiresAt = creditExpiresAt(c.earnedAt);
  // An unreadable date counts as expired: never give away a month we can't date.
  return expiresAt === null || now.getTime() >= instantMs(expiresAt) ? 'expired' : 'pending';
}

export function canClaimCredit(c: ReferralCredit, referrerStatus: BillingStatus, now: Date): 'ok' | 'not_pending' | 'expired' | 'not_paying' {
  const state = creditState(c, now);
  if (state === 'expired') return 'expired';
  if (state !== 'pending') return 'not_pending';
  return referrerStatus === 'active' ? 'ok' : 'not_paying';
}

export type ReferralIdentity = {
  ownerUserId: string;
  email: string;
  payerEmail?: string | null;
  phoneHash?: string | null;
  upiVpa?: string | null;
  cardTokenHash?: string | null;
  /** network:last4:issuer country. Not unique, so it only flags. */
  card?: string | null;
  signupIp?: string | null;
};

const clean = (v: string | null | undefined): string => (v ?? '').trim().toLowerCase();
const shared = (a: string | null | undefined, b: string | null | undefined): boolean => clean(a) !== '' && clean(a) === clean(b);

/**
 * Mirrors `private.normalise_email` in the database (the `trial_claims` key): lower case, trimmed, `+tag` dropped, and
 * dots removed on gmail.com / googlemail.com (which become gmail.com). Change both together.
 */
export function normaliseEmail(input: string | null | undefined): string {
  const v = (input ?? '').trim().toLowerCase();
  const at = v.lastIndexOf('@');
  if (at < 0) return v;
  let local = v.slice(0, at).replace(/\+.*$/, '');
  let domain = v.slice(at + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.replaceAll('.', '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}
const sameEmail = (a: string | null | undefined, b: string | null | undefined): boolean => normaliseEmail(a) !== '' && normaliseEmail(a) === normaliseEmail(b);

/** Is `b` really `a`? Also run it between `b` and the referrer's other invited coaches. `flag` is for an admin to look at. */
export function selfReferralVerdict(a: ReferralIdentity, b: ReferralIdentity): 'void' | 'flag' | 'ok' {
  const aEmails = [a.email, a.payerEmail];
  const sameEmailFound = [b.email, b.payerEmail].some((email) => aEmails.some((other) => sameEmail(email, other)));
  if (
    sameEmailFound ||
    a.ownerUserId === b.ownerUserId ||
    shared(a.phoneHash, b.phoneHash) ||
    shared(a.upiVpa, b.upiVpa) ||
    shared(a.cardTokenHash, b.cardTokenHash)
  ) {
    return 'void';
  }
  return shared(a.card, b.card) || shared(a.signupIp, b.signupIp) || isDisposableEmail(b.email) ? 'flag' : 'ok';
}

/**
 * One free month = the next payment date moves one calendar month later, clamped to the end of that month
 * (31 Jan becomes 28 or 29 Feb), time of day kept, in UTC. The claim function and the database use this exact rule.
 * Null when the date can't be read.
 */
export function addOneCalendarMonth(instant: string): string | null {
  const ms = instantMs(instant);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms);
  const lastDayNext = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0)).getUTCDate();
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, Math.min(d.getUTCDate(), lastDayNext), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()),
  ).toISOString();
}

/**
 * The only view of an invited coach that may reach the referrer's screen or any referrer-facing RPC (D7). The referrer
 * must never see signed up / paid once / waiting: those would show whether the invited coach is paying.
 */
export function referrerVisibleStage(q: ReferredQualification): 'invited' | 'earned' | 'not_counted' {
  if (q.kind === 'qualified') return 'earned';
  if (q.kind === 'void') return 'not_counted';
  return 'invited';
}
