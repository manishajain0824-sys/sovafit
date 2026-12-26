import { formatPrice, nextRenewal, PRICE_TIERS, renewalSentence, YEARLY_MONTHS, type BillingMarket, type RenewalConsentWords } from '@caltracker/shared';
import { longDate } from './plan-view';
import { WORDS } from './words';

export type Tier = 'solo' | 'pro' | 'studio';
export type Interval = 'monthly' | 'yearly';
export type Offer = {
  tier: Tier;
  interval: Interval;
  name: string;
  title: string;
  facts: { label: string; value: string }[];
  /** The saved words with the plan and price filled in, the price in bold. */
  sentence: string;
  note: string;
  /** `firstPaymentAt`: null when it is paid today. The server compares it, so what the coach read is what happens. */
  consent: { version: string; amountMinor: number; currency: string; firstPaymentAt: string | null };
  /** The free trial decides the first payment: nothing is paid today. */
  onTrial: boolean;
  /** "Next payment" or "First payment", and its day. */
  next: { label: string; day: string };
  price: string;
  clientLimit: number;
};

const TEN_MINUTES = 10 * 60_000;
/** Indian banks ask for approval of a repeating payment above this (in paise). */
const BANK_APPROVAL = 1_500_000;

export const PAID_TIERS = PRICE_TIERS.filter((t) => t.code !== 'free');

/** The small step before paying (pictures renew-2 to renew-7): what is paid today, the next payment and the words to agree to.
 *  Null when the words can't be shown: then there is nothing to agree to and nothing to buy. */
export function offerFor({ tier, interval, market, words, trialEndsAt, firstPaymentAt, now }: {
  tier: Tier; interval: Interval; market: BillingMarket; words: RenewalConsentWords;
  /** While the free trial runs, else null. */
  trialEndsAt: string | null;
  /** What the server said when it refused another one: it wins over our own clock. Null: today. */
  firstPaymentAt?: string | null;
  now: number;
}): Offer | null {
  const t = PAID_TIERS.find((p) => p.code === tier);
  if (!t) return null;
  const yearly = interval === 'yearly';
  const period = yearly ? 'year' : 'month';
  const amountMinor = t.monthlyMinor[market] * (yearly ? YEARLY_MONTHS : 1);
  const price = formatPrice(amountMinor, market);
  const sentence = renewalSentence(words.sentence, { plan: t.name, period, price: `**${price}**` });
  if (sentence === null) return null;
  // As billing_checkout_prepare: only Solo waits for the end of the trial, and only while more than 10 minutes are left.
  const own = tier === 'solo' && trialEndsAt !== null && Date.parse(trialEndsAt) > now + TEN_MINUTES ? trialEndsAt : null;
  const start = firstPaymentAt === undefined ? own : firstPaymentAt;
  const next = { label: start ? WORDS.firstPayment : WORDS.nextPayment, day: longDate(start ?? nextRenewal(now, period)) };
  const note = [
    ...(start ? [WORDS.cardCheck] : []),
    ...(yearly ? [WORDS.yearlyEmail] : []),
    ...(market === 'inr' && amountMinor > BANK_APPROVAL ? [WORDS.bankApproves] : []),
    WORDS.cancelAnyTime,
    ...(start || yearly ? [] : [WORDS.keepToEnd]),
  ].join(' ');
  return {
    tier, interval, name: t.name, title: WORDS.agreeTitle(t.name, yearly), price, clientLimit: t.clientLimit, next, note, onTrial: start !== null,
    facts: [
      { label: WORDS.clients, value: WORDS.upTo(t.clientLimit) },
      { label: WORDS.payToday, value: start ? WORDS.nothing : price },
      { label: next.label, value: WORDS.amountOn(price, next.day) },
    ],
    sentence,
    consent: { version: words.version, amountMinor, currency: market.toUpperCase(), firstPaymentAt: start },
  };
}
