// Coach billing step 4: client limits and paused clients, as the coach website and the phone see them
// (spec docs/superpowers/specs/2026-11-29-coach-billing-design.md §5, §6; mockups §3, §6, §7).
// The database refuses with SQLSTATE PT429 and one of three keywords as the message (20261130000300..20261130620000):
//   client_limit        an invite or a choice of active clients would go over the limit;
//   client_paused       a coach writing a paused client's training, or a paused client (locked out) writing anything;
//   active_choice_wait  the active clients were changed less than 30 days ago.
// The per-user rate limit uses PT429 too (with `rate_limited`), so isRateLimited (analytics/error-codes) leaves these out.
// The phone never shows prices, plans or upgrade wording (Apple): only clientPausedMessage reaches it.

import type { RenewalConsentWords } from './consent';
import type { BillingStatus } from './trial';

export const BILLING_REFUSALS = ['client_limit', 'client_paused', 'active_choice_wait'] as const;
export type BillingRefusal = (typeof BILLING_REFUSALS)[number];

type DbError = { code?: string | null; message?: string | null; hint?: string | null; details?: string | null };

/** Which billing refusal a database error is, or null. */
export function billingRefusal(error: DbError | null | undefined): BillingRefusal | null {
  if (!error || error.code !== 'PT429') return null;
  const hit = BILLING_REFUSALS.find((k) => k === error.message || k === error.hint);
  return hit ?? null;
}

/** The limit in a client_limit refusal's detail ("… at most 15 active clients …"), or null. */
export function limitFromDetail(detail: string | null | undefined): number | null {
  const m = /at most (\d+)/.exec(detail ?? '');
  return m ? Number(m[1]) : null;
}

/** Coach website: an invite refused at the limit (spec §6). */
export function clientLimitMessage(limit: number | null): string {
  const lead = limit === null ? "You've reached your plan's client limit." : `Your plan allows ${limit} clients.`;
  return `${lead} Upgrade, remove a client or cancel an invite to free a seat.`;
}

/** The phone's locked screen and refusals (spec §5). No prices, plans or upgrade wording. */
export const CLIENT_PAUSED_MESSAGE = 'Your coach has paused your account. Please contact your coach to continue.';


/** public.my_billing(ws), in camelCase. limit null = unlimited. */
export type BillingState = {
  enforced: boolean;
  /** Paused clients are locked out of the app and can't be messaged (app_config.billing_lock_min_build reached). */
  clientsLockedOut: boolean;
  /** app_config.billing_enabled: plans and the Subscription page exist (step 2/3). */
  enabled: boolean;
  /** The caller is the workspace owner (only the owner chooses who is active). */
  isOwner: boolean;
  status: BillingStatus;
  tier: string;
  /** How the running plan is paid. Null: no paid plan, or not known. */
  interval: PlanInterval | null;
  /** Razorpay stops at the end of the paid time (set there, not by the coach here). */
  cancelAtPeriodEnd: boolean;
  limit: number | null;
  active: number;
  paused: number;
  openInvites: number;
  seatsInUse: number;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  choiceFree: boolean;
  nextChoiceAt: string | null;
  /** The owner only; null for staff, or when it can't be read (then nothing is known, never "nothing may charge"). */
  payments: OwnerPayments | null;
};

export type PlanInterval = 'month' | 'year';

export type OwnerPayments = {
  /** open: asked just now. unconfirmed: no proof yet, checked daily. failed: it still may charge, the coach can ask again. */
  cancelRequest: 'none' | 'open' | 'unconfirmed' | 'confirmed' | 'failed';
  cancelRequestedAt: string | null;
  /** The payment company's own time. Null with confirmed and nothing that may still charge: stopped, date unknown. */
  paymentsStoppedAt: string | null;
  mayStillCharge: boolean;
  /** Why a new plan is refused: comped, already_subscribed, subscription_pending, old_plan_not_ended. Null: not refused. */
  newPlanBlocked: string | null;
  /** The paid plan that ended, while nothing replaced it. Null when there is none or it isn't known. */
  endedPlan: EndedPlan | null;
  /** The day the owner asked for the cancellation that is now confirmed. Null: it ended another way. */
  cancelledOn: string | null;
  /**
   * The plan of the subscription the cancel buttons are about: the one asked to stop, else the next one a press would end,
   * else the one that stopped. Null: not known (never a guess).
   */
  subscriptionPlan: { tier: EndedPlan['tier']; interval: PlanInterval } | null;
  /** What to know before offering a plan. Null: not known, so no plan is offered. `consent` null: no approved words yet. */
  checkout: { countrySupported: boolean; consent: RenewalConsentWords | null } | null;
};

export type EndedPlan = {
  tier: 'solo' | 'pro' | 'studio';
  /** When the plan stopped here, not when the payments stopped (paymentsStoppedAt). */
  endedAt: string;
  /** Only payments_failed may be shown as "your payments didn't go through". Null: not known. */
  reason: 'payments_failed' | 'refunded' | 'other' | null;
};

const CANCEL_REQUESTS: readonly OwnerPayments['cancelRequest'][] = ['none', 'open', 'unconfirmed', 'confirmed', 'failed'];

const STATUSES: readonly BillingStatus[] = ['trialing', 'free', 'active', 'past_due', 'lapsed', 'cancelled', 'comped'];
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);

const PAID_TIERS: readonly EndedPlan['tier'][] = ['solo', 'pro', 'studio'];
const END_REASONS: readonly NonNullable<EndedPlan['reason']>[] = ['payments_failed', 'refunded', 'other'];

function parseEndedPlan(raw: unknown): EndedPlan | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const tier = PAID_TIERS.find((t) => t === r.tier);
  const endedAt = strOrNull(r.ended_at);
  if (!tier || !endedAt) return null;
  return { tier, endedAt, reason: END_REASONS.find((x) => x === r.reason) ?? null };
}

const parseInterval = (v: unknown): PlanInterval | null => (v === 'month' || v === 'year' ? v : null);

function parseSubscriptionPlan(raw: unknown): OwnerPayments['subscriptionPlan'] {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const tier = PAID_TIERS.find((t) => t === r.tier);
  const interval = parseInterval(r.interval);
  return tier && interval ? { tier, interval } : null;
}

function parseCheckout(raw: unknown): OwnerPayments['checkout'] {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as { country_supported?: unknown; consent?: { version?: unknown; sentence?: unknown } | null };
  if (typeof r.country_supported !== 'boolean') return null;
  const version = strOrNull(r.consent?.version);
  const sentence = strOrNull(r.consent?.sentence);
  return { countrySupported: r.country_supported, consent: version && sentence ? { version, sentence } : null };
}

function parseOwnerPayments(raw: unknown): OwnerPayments | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const cancelRequest = CANCEL_REQUESTS.find((c) => c === r.cancel_request);
  if (!cancelRequest || typeof r.may_still_charge !== 'boolean') return null;
  return {
    cancelRequest,
    cancelRequestedAt: strOrNull(r.cancel_requested_at),
    paymentsStoppedAt: strOrNull(r.payments_stopped_at),
    mayStillCharge: r.may_still_charge,
    newPlanBlocked: strOrNull(r.new_plan_blocked),
    endedPlan: parseEndedPlan(r.ended_plan),
    cancelledOn: strOrNull(r.cancelled_on),
    subscriptionPlan: parseSubscriptionPlan(r.subscription_plan),
    checkout: parseCheckout(r.checkout),
  };
}

/** Reads my_billing's JSON; null when it isn't the expected shape (then the site behaves as if billing were off). */
export function parseBillingState(raw: unknown): BillingState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.enforced !== 'boolean' || !STATUSES.includes(r.status as BillingStatus)) return null;
  if (!(r.limit === null || isCount(r.limit))) return null;
  if (![r.active, r.paused, r.open_invites, r.seats_in_use].every(isCount)) return null;
  return {
    enforced: r.enforced,
    clientsLockedOut: r.clients_locked_out === true,
    enabled: r.enabled === true,
    isOwner: r.is_owner === true,
    status: r.status as BillingStatus,
    tier: typeof r.tier === 'string' ? r.tier : 'free',
    interval: parseInterval(r.interval),
    cancelAtPeriodEnd: r.cancel_at_period_end === true,
    limit: r.limit,
    active: r.active as number,
    paused: r.paused as number,
    openInvites: r.open_invites as number,
    seatsInUse: r.seats_in_use as number,
    trialEndsAt: strOrNull(r.trial_ends_at),
    currentPeriodEnd: strOrNull(r.current_period_end),
    choiceFree: r.choice_free !== false,
    nextChoiceAt: strOrNull(r.next_choice_at),
    payments: parseOwnerPayments(r.payments),
  };
}

/** Seats still free, or null when nothing is limited (billing not enforced, or unlimited). */
export function seatsLeft(s: BillingState | null): number | null {
  if (!s || !s.enforced || s.limit === null) return null;
  return Math.max(0, s.limit - s.seatsInUse);
}

export type BillingBanner = {
  kind: 'payment_failed' | 'paused' | 'lapsed' | 'trial';
  tone: 'warning' | 'info';
  title: string;
  body: string;
  action: { label: string; href: string };
};

export const SUBSCRIPTION_HREF = '/subscription';
export const CHOOSE_ACTIVE_HREF = '/clients/choose-active';
const DAY_MS = 24 * 60 * 60 * 1000;
/** The trial banner shows for the trial's last 14 days (mockups §3). */
export const TRIAL_BANNER_DAYS = 14;

/**
 * The one banner the coach website shows, most urgent first: payment failed, clients paused, subscription ended, trial
 * days left. Null while billing is not enforced, for unlimited (comped) workspaces, or when nothing applies.
 */
export function billingBanner(s: BillingState | null, now: number): BillingBanner | null {
  if (!s || !s.enforced || s.limit === null) return null;
  // While an old plan may still charge, no new one can be bought: the banner never offers it.
  const blocked = s.payments !== null && (s.payments.mayStillCharge || s.payments.newPlanBlocked !== null);
  if (s.status === 'past_due') {
    return {
      kind: 'payment_failed',
      tone: 'warning',
      title: "Your payment didn't go through.",
      body: "We'll try again soon. Nothing has changed for you or your clients.",
      action: { label: 'Update payment', href: SUBSCRIPTION_HREF },
    };
  }
  if (s.paused > 0) {
    return {
      kind: 'paused',
      tone: 'warning',
      title: s.paused === 1 ? '1 client is paused.' : `${s.paused} clients are paused.`,
      body: "They can't use the app until they're active again. Nothing is deleted.",
      action: { label: blocked ? "Choose who's active" : "Upgrade or choose who's active", href: CHOOSE_ACTIVE_HREF },
    };
  }
  const ended = s.status === 'lapsed'
    || (s.status === 'cancelled' && (!s.currentPeriodEnd || Date.parse(s.currentPeriodEnd) <= now));
  if (ended) {
    return {
      kind: 'lapsed',
      tone: 'info',
      title: `Your subscription has ended. You're on Free (${s.limit} clients).`,
      body: 'All your data is kept.',
      action: { label: blocked ? 'Subscription' : 'Choose a plan', href: SUBSCRIPTION_HREF },
    };
  }
  if (s.status === 'trialing' && s.trialEndsAt) {
    const left = Date.parse(s.trialEndsAt) - now;
    if (Number.isNaN(left) || left <= 0 || left > TRIAL_BANNER_DAYS * DAY_MS) return null;
    const days = Math.ceil(left / DAY_MS);
    return {
      kind: 'trial',
      tone: 'info',
      title: left < DAY_MS && new Date(now).getUTCDate() === new Date(now + left).getUTCDate()
        ? 'Your free trial ends today.'
        : `${days} ${days === 1 ? 'day' : 'days'} left in your free trial.`,
      body: 'Your clients and programs stay whatever you choose.',
      action: { label: blocked ? 'Subscription' : 'Choose a plan', href: SUBSCRIPTION_HREF },
    };
  }
  return null;
}
