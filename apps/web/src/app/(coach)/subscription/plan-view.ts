import {
  formatPrice, PRICE_TIERS, renewalSentence, YEARLY_MONTHS,
  type BillingMarket, type BillingState, type OwnerPayments, type PlanInterval, type TrialState,
} from '@caltracker/shared';
import { WORDS } from './words';

// What Settings › Subscription shows, worked out in one place from what the database says (my_billing), without a browser.
// Rules that must hold: never "cancelled", "stopped" or a next payment unless it is known; `payments` null (staff, or not
// readable) means not known, so no button, no "Stopped" and no plan picker; one press ends one subscription, so whether
// anything may still charge is always read again.

export type Message = { tone: 'waiting' | 'stopped' | 'failed'; text: string };
export type Question = {
  kind: 'cancel' | 'stop';
  title: string;
  /** `alert`: the red mark, for what the coach loses. */
  points: { alert: boolean; text: string }[];
  note: string | null;
};
export type PlanView = {
  title: string;
  chip: { tone: 'neutral' | 'success' | 'warning'; label: string } | null;
  facts: { label: string; value: string }[];
  message: Message | null;
  note: string | null;
  /** The old plan's own card, when a trial or the Free plan runs beside it. */
  oldPlan: { title: string; text: string; message: Message | null } | null;
  /** The button and its question sit in the old plan's card when there is one, else in the plan card. */
  question: Question | null;
  /** Known to be stopped. Right after the coach's own stop: the green message, in the old plan's card or the plan card (title
   *  null), instead of the row `fact`. */
  stopped: { message: Message; title: string | null; fact: string | null } | null;
  whosActive: { title: string; text: string } | null;
  /** The clients meter belongs to the picture of a paid plan. */
  paid: boolean;
  /** `later`: no new plan while the old one may still charge. `country`: not sold there. `noWords`: no renewal words to agree
   *  to (or not known), so nothing can be bought. Null: nothing about buying. */
  choose: 'picker' | 'later' | 'country' | 'noWords' | null;
};

export type PlanViewInput = {
  billing: BillingState;
  trial: TrialState;
  market: BillingMarket;
  /** app_config: may a coach buy (in this currency), and may a coach cancel. */
  switches: { checkout: boolean; cancel: boolean };
  /** When the running plan's price was last paid. Null: not known, so the 7-day refund line is left out. */
  paidAt: string | null;
  now: number;
};

/** A yearly payment can be refunded in part this long after it was paid. */
const REFUND_MS = 7 * 86_400_000;
const FREE = PRICE_TIERS.find((t) => t.code === 'free')?.clientLimit ?? 5;
const TRIAL = PRICE_TIERS.find((t) => t.code === 'solo')?.clientLimit ?? 15;
const nameOf = (tier: string | null | undefined): string | null => PRICE_TIERS.find((t) => t.code === tier && t.code !== 'free')?.name ?? null;

const format = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
  return (iso: string) => f.format(new Date(iso));
};
export const longDate = format({ day: 'numeric', month: 'long', year: 'numeric' });
export const dayMonth = format({ day: 'numeric', month: 'long' });

export function planPrice(tier: string, interval: PlanInterval | null, market: BillingMarket): string | null {
  const t = PRICE_TIERS.find((p) => p.code === tier && p.code !== 'free');
  if (!t || !interval) return null;
  const monthly = t.monthlyMinor[market];
  return interval === 'month' ? WORDS.aMonth(formatPrice(monthly, market)) : WORDS.aYear(formatPrice(monthly * YEARLY_MONTHS, market));
}

export function planView({ billing, trial, market, switches, paidAt, now }: PlanViewInput): PlanView {
  const { status, payments: p } = billing;
  const later = (iso: string | null): iso is string => iso !== null && Date.parse(iso) > now;
  const waiting = p?.cancelRequest === 'open' || p?.cancelRequest === 'unconfirmed';
  const failed = p?.cancelRequest === 'failed' && p.mayStillCharge;
  const canAsk = switches.cancel && p?.mayStillCharge === true && !waiting;
  const overLimit = billing.enforced && billing.active > FREE;
  const toFree = (lead: string) => ({ alert: overLimit, text: overLimit ? `${lead} ${WORDS.chooseWho(billing.active)}` : lead });
  const point = (text: string) => ({ alert: false, text });
  const fact = (label: string, value: string | null) => (value === null ? [] : [{ label, value }]);
  const message = (waitingText: string, failedText: string): Message | null =>
    waiting ? { tone: 'waiting', text: waitingText } : failed ? { tone: 'failed', text: failedText } : null;

  const base: PlanView = {
    title: WORDS.freePlan, chip: null, facts: [], message: null, note: null, oldPlan: null, question: null, stopped: null,
    whosActive: null, paid: false, choose: null,
  };

  // A paid plan is running, or its paid time still is.
  const running = status === 'active' || status === 'past_due' || (status === 'cancelled' && billing.tier !== 'free' && later(billing.currentPeriodEnd));
  if (running) {
    const name = nameOf(billing.tier) ?? billing.tier;
    const paid = { ...base, title: WORDS.plan(name), paid: true };
    const price = fact(WORDS.price, planPrice(billing.tier, billing.interval, market));
    const ends = later(billing.currentPeriodEnd) ? billing.currentPeriodEnd : null;

    // A plan that is already cancelled: the request is about another subscription (the old plan's card below).
    if (waiting && status !== 'cancelled') {
      return { ...paid, chip: { tone: 'warning', label: WORDS.chipChecking }, message: message(WORDS.cancelUnconfirmed, WORDS.cancelFailed),
        facts: [...price, ...fact(WORDS.youAsked, p.cancelRequestedAt && longDate(p.cancelRequestedAt))] };
    }
    if (ends && (status === 'cancelled' || billing.cancelAtPeriodEnd)) {
      const day = dayMonth(ends);
      return { ...paid,
        chip: { tone: 'warning', label: WORDS.chipEnds(day) },
        // "None" only when nothing can charge any more, as far as Razorpay told us.
        facts: [...(p && !p.mayStillCharge ? fact(WORDS.nextPayment, WORDS.none) : []),
          ...fact(WORDS.youCancelled, p?.cancelledOn ? longDate(p.cancelledOn) : null),
          ...fact(WORDS.planUntil(name), longDate(ends)), ...fact(WORDS.afterThat, WORDS.freeAfter(FREE))],
        note: WORDS.changedMind(day),
        whosActive: overLimit ? { title: WORDS.before(day), text: WORDS.overLimit(billing.active, FREE) } : null,
        // Cancelled, but another subscription may still charge.
        ...(status === 'cancelled' ? oldPlanCard(p, canAsk, null, null) : {}),
      };
    }
    const lastFailed = status === 'past_due';
    const refundable = paidAt !== null && now - Date.parse(paidAt) <= REFUND_MS;
    // Not readable: a cancellation may be on its way, so nothing is said about the next payment.
    const charges = p?.mayStillCharge === true;
    const points = ends
      ? [point(WORDS.keepUntil(name, longDate(ends))), point(WORDS.noMorePayments), toFree(WORDS.thenFree(FREE))]
      : lastFailed
        ? [point(WORDS.failedEndsToday(name)), point(WORDS.wontTryCard), toFree(WORDS.moveFree(FREE))]
        : [point(WORDS.noMorePayments), toFree(WORDS.moveFree(FREE))];
    return { ...paid,
      chip: lastFailed ? { tone: 'warning', label: WORDS.chipFailed } : p ? { tone: 'success', label: WORDS.chipActive } : null,
      facts: [...price, ...(lastFailed || !ends || !charges ? [] : fact(WORDS.nextPayment, longDate(ends)))],
      note: lastFailed && charges ? WORDS.tryingAgain : null,
      message: message(WORDS.cancelUnconfirmed, WORDS.cancelFailed),
      question: canAsk ? { kind: 'cancel', title: WORDS.cancelTitle(name), points: [...points, point(WORDS.nothingDeleted)],
        note: billing.interval === 'year' && refundable ? WORDS.yearlyRefund : null } : null,
    };
  }

  const picker = switches.checkout ? chooseCard(p) : null;
  const stoppedAt = p?.cancelRequest === 'confirmed' && !p.mayStillCharge ? WORDS.stopped(p.paymentsStoppedAt && longDate(p.paymentsStoppedAt)) : null;
  const whosActive = overLimit && billing.limit === FREE ? { title: WORDS.whosActive, text: WORDS.overLimit(billing.active, FREE) } : null;

  const onTrial = status === 'trialing' && trial.kind === 'trial';
  const free: PlanView = { ...base,
    title: status === 'trialing' ? WORDS.freeTrial : WORDS.freePlan,
    chip: onTrial ? { tone: 'neutral', label: WORDS.chipDaysLeft(trial.daysLeft) } : null,
    whosActive, choose: picker };
  const facts = [
    ...(onTrial ? fact(WORDS.until, longDate(trial.endsAt)) : []),
    ...fact(WORDS.clients, status === 'trialing' ? WORDS.upToEverything(TRIAL) : WORDS.upTo(FREE)),
    ...(status === 'free' && trial.kind === 'ended' && billing.trialEndsAt ? fact(WORDS.yourTrial, WORDS.ended(longDate(billing.trialEndsAt))) : []),
  ];

  // Chosen and approved, waiting for the first payment.
  if (p?.newPlanBlocked === 'subscription_pending' && status !== 'comped') {
    const chosen = p.subscriptionPlan;
    const name = nameOf(chosen?.tier);
    // Only Solo waits for the end of the trial; the others are charged at once.
    const first = onTrial && chosen?.tier === 'solo' ? trial.endsAt : null;
    const price = chosen && planPrice(chosen.tier, chosen.interval, market);
    if (waiting) {
      return { ...free, facts: [...facts, ...fact(WORDS.youAsked, p.cancelRequestedAt && longDate(p.cancelRequestedAt))],
        message: message(WORDS.cancelUnconfirmed, WORDS.cancelFailed) };
    }
    return { ...free,
      facts: [...(name && price ? fact(WORDS.then, `${name}, ${price}`) : facts), ...fact(WORDS.firstPayment, first && longDate(first))],
      message: message(WORDS.cancelUnconfirmed, WORDS.cancelFailed),
      question: canAsk && name ? { kind: 'cancel', title: WORDS.cancelTitle(name), note: null, points: [
        point(first ? WORDS.nothingPaid : WORDS.noMorePayments),
        ...(onTrial ? [point(WORDS.trialRuns(longDate(trial.endsAt))), toFree(WORDS.thenFree(FREE))] : [status === 'trialing' ? toFree(WORDS.moveFree(FREE)) : point(WORDS.stayFree)]),
        point(WORDS.nothingDeleted)] } : null,
    };
  }

  // The plan is over: the Free plan applies, and the old plan's payments are part of the same card.
  if (status === 'lapsed' || status === 'cancelled') {
    // Until the hourly job has tidied up, the plan that just ran out is still the workspace's own.
    const ended = p?.endedPlan ?? (nameOf(billing.tier) && billing.currentPeriodEnd && !later(billing.currentPeriodEnd) ? { tier: billing.tier, endedAt: billing.currentPeriodEnd, reason: null } : null);
    const endedName = nameOf(ended?.tier);
    const name = nameOf(p?.subscriptionPlan?.tier) ?? endedName;
    const known = message(WORDS.stopUnconfirmed, WORDS.stopFailed);
    return { ...base,
      facts: [...fact(WORDS.clients, WORDS.upTo(FREE)), ...(ended && endedName ? fact(WORDS.yourPlan(endedName), WORDS.ended(longDate(ended.endedAt))) : []),
        ...fact(WORDS.payments, stoppedAt)],
      message: known,
      note: known || !p?.mayStillCharge ? null
        : endedName && ended?.reason === 'payments_failed' ? `${WORDS.endedByPayments(endedName)} ${WORDS.mayTryCard}` : WORDS.mayTryCard,
      question: canAsk ? stopQuestion(name, WORDS.stayFree) : null,
      stopped: stoppedAt ? { message: { tone: 'stopped', text: WORDS.stoppedNow(name) }, title: null, fact: WORDS.payments } : null,
      whosActive, choose: picker,
    };
  }

  const name = nameOf(p?.subscriptionPlan?.tier);
  return { ...free,
    facts: [...facts, ...fact(WORDS.oldPayments(name), stoppedAt)],
    ...oldPlanCard(p, canAsk, stoppedAt && WORDS.oldPayments(name), status === 'trialing' ? WORDS.trialStays : status === 'free' ? WORDS.stayFree : null) };
}

function chooseCard(p: OwnerPayments | null): PlanView['choose'] {
  if (!p || (p.newPlanBlocked !== null && p.newPlanBlocked !== 'old_plan_not_ended')) return null;
  if (p.checkout?.countrySupported === false) return 'country';
  if (p.newPlanBlocked !== null) return 'later';
  const words = p.checkout?.consent;
  return words && renewalSentence(words.sentence, { plan: 'x', period: 'month', price: 'x' }) !== null ? 'picker' : 'noWords';
}

function stopQuestion(name: string | null, stays: string | null): Question {
  return { kind: 'stop', title: WORDS.stopTitle, note: null,
    points: [WORDS.tellRazorpay(name), ...(stays ? [stays] : []), WORDS.nothingDeleted].map((text) => ({ alert: false, text })) };
}

/** An old plan that may still charge beside what runs now, in its own card. `fact`: the row that says it is stopped. */
function oldPlanCard(p: OwnerPayments | null, canAsk: boolean, fact: string | null, stays: string | null): Pick<PlanView, 'oldPlan' | 'question' | 'stopped'> {
  const waiting = p?.cancelRequest === 'open' || p?.cancelRequest === 'unconfirmed';
  const name = nameOf(p?.subscriptionPlan?.tier);
  const title = WORDS.oldPlanTitle(name);
  if (!p || !(p.mayStillCharge || waiting)) {
    const stopped = p?.cancelRequest === 'confirmed';
    return { oldPlan: null, question: null, stopped: stopped ? { message: { tone: 'stopped', text: WORDS.stoppedNow(name) }, title, fact } : null };
  }
  return {
    oldPlan: {
      title,
      text: [p.endedPlan && WORDS.oldPlanEnded(longDate(p.endedPlan.endedAt)), WORDS.oldPlanMayTry, stays === WORDS.trialStays && stays].filter(Boolean).join(' '),
      message: waiting ? { tone: 'waiting', text: WORDS.stopUnconfirmed } : p.cancelRequest === 'failed' ? { tone: 'failed', text: WORDS.stopFailed } : null,
    },
    question: canAsk ? stopQuestion(name, stays) : null,
    stopped: null,
  };
}
