import { SUPPORT_EMAIL } from '@caltracker/shared';

// Every sentence of the plan cards and the cancel questions on Settings › Subscription. Drafts until a lawyer has read them:
// keep them all here, so a change is one file. `**bold**` marks the bold part; the support address becomes a link.

export const RETRY = `Please try again, or write to ${SUPPORT_EMAIL}.`;
const CHECKING = 'We’re checking with Razorpay. Please look here again tomorrow.';

/** "your old Pro plan", or "your old plan" when its name isn't known. */
const old = (name: string | null) => (name ? `your old ${name} plan` : 'your old plan');
const Old = (name: string | null) => (name ? `Your old ${name} plan` : 'Your old plan');

export const WORDS = {
  help: `Questions? Write to ${SUPPORT_EMAIL}.`,

  // The plan card
  freePlan: 'Free plan',
  freeTrial: 'Free trial',
  plan: (name: string) => `${name} plan`,
  chipActive: 'Active',
  chipChecking: 'Checking',
  chipFailed: 'Payment failed',
  chipDaysLeft: (days: number) => `${days} ${days === 1 ? 'day' : 'days'} left`,
  chipEnds: (day: string) => `Ends ${day}`,
  price: 'Price',
  aMonth: (price: string) => `${price} a month`,
  aYear: (price: string) => `${price} a year`,
  nextPayment: 'Next payment',
  none: 'None',
  clients: 'Clients',
  upTo: (n: number) => `Up to ${n}`,
  upToEverything: (n: number) => `Up to ${n}, every feature`,
  until: 'Until',
  planUntil: (name: string) => `${name} until`,
  afterThat: 'After that',
  freeAfter: (n: number) => `Free plan, up to ${n} clients`,
  then: 'Then',
  firstPayment: 'First payment',
  yourPlan: (name: string) => `Your ${name} plan`,
  yourTrial: 'Your free trial',
  ended: (date: string) => `Ended ${date}`,
  payments: 'Payments',
  oldPayments: (name: string | null) => (name ? `Old ${name} plan payments` : 'Old plan payments'),
  stopped: (date: string | null) => (date ? `Stopped ${date}` : 'Stopped'),
  youAsked: 'You asked to cancel',
  youCancelled: 'You cancelled',
  tryingAgain: 'Razorpay will try again and email you a link to update your card. Your clients can still train.',
  endedByPayments: (name: string) => `${name} ended because your payments didn’t go through.`,
  mayTryCard: 'Razorpay may still try your card.',
  changedMind: (day: string) => `Changed your mind? Write to ${SUPPORT_EMAIL} before ${day} and we’ll keep it going.`,
  oldPlanTitle: Old,
  oldPlanEnded: (date: string) => `This plan ended on ${date}.`,
  oldPlanMayTry: 'Razorpay may still try your card for it.',

  // What we know after a cancel or stop
  cancelUnconfirmed: `We couldn’t confirm your cancellation yet. ${CHECKING}`,
  stopUnconfirmed: `We couldn’t confirm the payments are stopped yet. ${CHECKING}`,
  cancelFailed: `We couldn’t cancel your plan. ${RETRY}`,
  stopFailed: `We couldn’t stop the payments, so Razorpay may still try your card. ${RETRY}`,
  // No answer after pressing (picture cancel-6), once the plan was read again. The three others are drafts in its words.
  cancelNothing: 'Couldn’t cancel. Your plan is still running. Check your connection and try again.',
  stopNothing: 'Couldn’t stop the payments. Razorpay may still try your card. Check your connection and try again.',
  cancelUnknown: 'No connection. We can’t tell yet if your plan was cancelled. Check your connection and try again.',
  stopUnknown: 'No connection. We can’t tell yet if the payments were stopped. Check your connection and try again.',
  stoppedNow: (name: string | null) => `The payments are stopped. Your card won’t be tried again for ${old(name)}.`,

  // The questions
  cancelPlan: 'Cancel plan',
  cancelling: 'Cancelling…',
  keepPlan: 'Keep my plan',
  cancelTitle: (name: string) => `Cancel your ${name} plan?`,
  keepUntil: (name: string, date: string) => `You keep ${name} until **${date}**. It’s already paid for.`,
  noMorePayments: 'No more payments after today.',
  failedEndsToday: (name: string) => `Your last payment didn’t go through, so ${name} **ends today**.`,
  wontTryCard: 'We won’t try your card again.',
  nothingPaid: 'You haven’t paid anything, and you won’t be charged.',
  trialRuns: (date: string) => `Your free trial still runs until **${date}**, with every feature.`,
  thenFree: (free: number) => `Then you move to the Free plan, with up to ${free} clients.`,
  moveFree: (free: number) => `You move to the Free plan, with up to ${free} clients.`,
  chooseWho: (active: number) => `You have ${active}, so you choose who stays active. The others are paused.`,
  nothingDeleted: 'Nothing is deleted.',
  yearlyRefund: `Paid in the last 7 days? Write to ${SUPPORT_EMAIL} and we’ll refund the unused part of the year.`,
  stopPayments: 'Stop the payments',
  stopping: 'Stopping…',
  notNow: 'Not now',
  stopTitle: 'Stop the payments?',
  tellRazorpay: (name: string | null) => `We’ll tell Razorpay to stop trying your card for ${old(name)}.`,
  stayFree: 'You stay on the Free plan.',
  trialStays: 'Your free trial stays as it is.',

  // The cards below
  seats: (used: number, limit: number) => `${used} of ${limit} active clients. Pending invites count until they’re accepted or cancelled.`,
  // Choosing a plan
  monthly: 'Monthly',
  yearly: 'Yearly',
  billingPeriod: 'Billing period',
  upToClients: (n: number) => `Up to ${n} clients`,
  choose: 'Choose',
  payNote: 'You pay on the secure Razorpay page. Plans renew until you cancel.',
  paymentFailed: 'The payment did not go through. Please try again.',
  paidPlans: 'Paid plans',
  noCountry: 'Paid plans aren’t available in your country yet.',
  freeKeepsWorking: (free: number) => `Your Free plan keeps working, with up to ${free} clients.`,
  // Not drawn: no approved renewal words yet, so nothing can be bought.
  cannotBuy: `Paid plans can’t be bought just now. Please try again later, or write to ${SUPPORT_EMAIL}.`,

  // Agreeing to renewals. The sentence next to the box is not here: it comes from the database, exactly as it is saved.
  agreeTitle: (name: string, yearly: boolean) => `${name}, ${yearly ? 'yearly' : 'monthly'}`,
  payToday: 'You pay today',
  nothing: 'Nothing',
  amountOn: (price: string, date: string) => `${price} on ${date}`,
  tickFirst: 'Tick the box to continue.',
  cancelAnyTime: 'You can cancel any time in Settings › Subscription.',
  keepToEnd: 'You keep the plan to the end of the time you paid for.',
  yearlyEmail: 'We’ll email you 7 days before each yearly payment.',
  bankApproves: 'Your bank may also ask you to approve it.',
  cardCheck: 'Razorpay checks your card today.',
  toPayment: 'Continue to payment',
  opening: 'Opening Razorpay…',
  couldNotOpen: 'Couldn’t open the payment page. You haven’t been charged. Check your connection and try again.',

  // After paying, until Razorpay confirms it
  chipConfirming: 'Confirming',
  confirming: 'Thank you! Your payment is being confirmed. This page updates by itself, and a receipt is on its way to your email.',
  // Not drawn: nothing was paid today, so no receipt is promised.
  confirmingTrial: 'Thank you! Your plan is being confirmed. This page updates by itself.',

  before: (day: string) => `Before ${day}`,
  whosActive: 'Who’s active',
  overLimit: (active: number, free: number) =>
    `You have ${active} active clients and the Free plan holds ${free}. Choose who stays active. The others are paused, not deleted.`,
  chooseActive: 'Choose who’s active',
  choosePlan: 'Choose a plan',
  chooseLater: 'You can choose a new plan once the payments for your old plan are stopped. That way you’re never charged twice.',
} as const;
