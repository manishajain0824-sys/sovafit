import type { PillTone } from '@/components/pill';
import { moneyLabel } from './billing';

/**
 * The words of the "Needs attention" list on the Billing log page (admin_billing_list). Drawn and approved on 26 Dec 2026:
 * change a sentence only with a new drawing. Ids only show in an opened row.
 */

type Subscription = 'cancel_failed' | 'cancel_waiting' | 'deletion_blocked' | 'ended_not_saved' | 'not_found' | 'never_approved';
export type BillingListKind = Subscription | 'double_charge_two_subscriptions' | 'double_charge_one_subscription' | 'receipt_held' | 'flagged' | 'gave_up';

/** A row of admin_billing_list. The generated types call every column non-null; these are the real nulls. */
export type BillingListRow = {
  kind: BillingListKind;
  workspace_id: string | null;
  workspace_name: string | null;
  happened_at: string | null;
  reason: string | null;
  event_type: string | null;
  subscription_id: string | null;
  subscription_ended: boolean;
  payment_id: string | null;
  paid_at: string | null;
  amount_minor: number | null;
  currency: string | null;
  other_payment_id: string | null;
  other_paid_at: string | null;
  last_answer: 'ended' | 'there' | 'not_found' | null;
  last_status: string | null;
  last_answered_at: string | null;
  delete_allowed_until: string | null;
  right_account: boolean;
  paid_twice_listed: boolean;
  ends_with_trial: boolean;
  /** Another plan of this coach is running: only then is "no running plan here" untrue. */
  plan_running: boolean;
  can_check: boolean;
  handle_kind: 'event' | 'receipt' | null;
  handle_id: string | null;
};

/** Words with a time in them, which the browser writes in the admin's own time zone. */
export type Words = ReadonlyArray<string | { at: string; kind: 'time' | 'datetime' }>;
export type Fact = { label: string; id: string } | { label: string; words: Words };
export type RowView = {
  key: string;
  coach: string;
  pill: string;
  tone: PillTone;
  say: Words;
  /** What to do: the bold line of an opened row. */
  todo: string | null;
  facts: Fact[];
  /** Razorpay's last answer; null on rows that aren't about one. */
  last: Words | null;
  action: 'check' | 'handle' | null;
  /** The grey line beside the button, or alone. */
  note: string | null;
};

export const CHECK_NOTE = 'Only asks Razorpay. It doesn’t refund or cancel anything.';
export const NO_ANSWER = 'Couldn’t check: Razorpay didn’t answer. Nothing changed. Try again in a few minutes.';
/** In the Delete coach window: the check may have ended the hour in which this coach could be deleted. */
export const NO_ANSWER_DELETE = 'Couldn’t check. Nothing changed at Razorpay. Check again before you delete this coach.';
export const ALREADY_HANDLED = 'Someone already handled this.';
const HANDLE_RECEIPT = '“Mark handled” doesn’t send the receipt.';
const HANDLE_EVENT = '“Mark handled” doesn’t refund or cancel anything.';
const GOES_AWAY = 'This row goes away when the payment is refunded.';
const CANCEL_THERE = 'Cancel it in the Razorpay dashboard, then press Check.';

const SUBSCRIPTION_KINDS: ReadonlySet<string> = new Set<Subscription>(['cancel_failed', 'cancel_waiting', 'deletion_blocked', 'ended_not_saved', 'not_found', 'never_approved']);

/** Rows about one subscription: what the Delete coach window shows. */
export const isSubscriptionRow = (row: BillingListRow): boolean => SUBSCRIPTION_KINDS.has(row.kind);

/** The same row before and after a check, also when its kind changes. */
export function rowKey(row: BillingListRow): string {
  if (isSubscriptionRow(row)) return `sub:${row.subscription_id}`;
  return [row.kind, row.handle_id ?? row.payment_id, row.subscription_id, row.happened_at].join(':');
}

/** Rows the admin already saw stay in their place; a new one comes right after the row before it. */
export function keepPlaces(seen: readonly string[], rows: readonly BillingListRow[]): BillingListRow[] {
  const place = (row: BillingListRow) => seen.indexOf(rowKey(row));
  const out = rows.filter((r) => place(r) >= 0).sort((a, b) => place(a) - place(b));
  rows.forEach((row, i) => {
    if (place(row) >= 0) return;
    const before = rows[i - 1];
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, row);
  });
  return out;
}

export const coachName = (row: Pick<BillingListRow, 'workspace_name'>): string => row.workspace_name ?? 'Coach not known';

const withStatus = (words: string, status: string | null) => (status && status !== 'other' ? `${words} (${status})` : words);

function answerWords(answer: BillingListRow['last_answer'], status: string | null): string {
  switch (answer) {
    case 'ended':
      return 'Ended';
    case 'not_found':
      return 'Not found';
    case 'there':
      return withStatus(status === 'created' ? 'Waiting for the coach' : 'Still there', status);
    default:
      return 'None yet';
  }
}

function lastAnswer(row: BillingListRow): Words {
  const words = answerWords(row.last_answer, row.last_status);
  return row.last_answered_at ? [`${words} · `, { at: row.last_answered_at, kind: 'datetime' }] : [words];
}

const id = (label: string, value: string | null): Fact[] => (value ? [{ label, id: value }] : []);
const time = (label: string, at: string | null): Fact[] => (at ? [{ label, words: [{ at, kind: 'datetime' }] }] : []);
const said = (label: string, value: string | null | undefined): Fact[] => (value ? [{ label, words: [value] }] : []);
const amount = (row: BillingListRow) => said('Amount', row.amount_minor !== null && row.currency ? moneyLabel(row.amount_minor, row.currency) : null);

const RECEIPT: Record<string, { say: string; todo: string }> = {
  amount_differs: {
    say: 'We held the receipt because the amount isn’t the plan’s price.',
    todo: 'Compare the amount in the Razorpay dashboard. If it’s right, ask a developer to send the receipt. If it’s wrong, refund it there.',
  },
  double_charge: {
    say: 'We held the receipt because the coach was charged twice.',
    todo: 'Refund one of the two payments in the Razorpay dashboard. The Paid twice row shows which.',
  },
  period_unknown: {
    say: 'We held the receipt because we don’t know which time it pays for.',
    todo: 'Ask a developer which dates this payment covers, before a receipt is sent.',
  },
  date_unverified: {
    say: 'We held the receipt because the cancel date isn’t certain.',
    todo: 'Look up in the Razorpay dashboard when the subscription ends. Then ask a developer to send the receipt.',
  },
};

type FlagWords = { say: string; todo: string };
const TECHNICAL: FlagWords = { say: 'What Razorpay told us doesn’t fit what we saved.', todo: 'Ask a developer before you press Mark handled.' };
const SECOND: FlagWords = { say: 'The coach bought a second plan.', todo: 'Look in the Razorpay dashboard and cancel the one that isn’t needed.' };
const WRONG_PRICE: FlagWords = {
  say: 'Razorpay charged something that isn’t one of our prices.',
  todo: 'Compare the payment in the Razorpay dashboard, and refund it there if it’s wrong.',
};
const REFUNDED: FlagWords = { say: 'A payment was refunded in Razorpay.', todo: 'Check that the plan should go on. If not, cancel the subscription there.' };
const TAKEN_BACK: FlagWords = { say: 'The coach’s bank took a payment back.', todo: 'Check in the Razorpay dashboard that the subscription is cancelled.' };
const NOT_EXPECTED: FlagWords = { say: 'Razorpay charged a subscription we don’t expect.', todo: 'Look it up in the Razorpay dashboard and cancel it there if nobody needs it.' };
const NEAR_CANCEL: FlagWords = {
  say: 'Razorpay charged near the cancel date. We can’t tell if it was after it.',
  todo: 'Compare both dates in the Razorpay dashboard. If the payment came after the cancel date, refund it there.',
};

/** Every reason billing_events.flag can hold (billing_apply, billing-webhook, billing-retry); a test compares it with them. */
export const FLAG_WORDS: Readonly<Record<string, FlagWords>> = {
  charge_after_cancel: {
    say: 'Razorpay told us it charged this coach after the plan was cancelled.',
    todo: 'Look at this payment in the Razorpay dashboard and refund it there if it’s wrong.',
  },
  charge_after_cancel_unverified: NEAR_CANCEL,
  charge_after_cancel_check_date: NEAR_CANCEL,
  unknown_payment: {
    say: 'Razorpay told us about a payment we don’t know.',
    todo: 'Look it up in the Razorpay dashboard. If you can’t tell whose it is, ask a developer before refunding.',
  },
  second_subscription: SECOND,
  second_subscription_cancelled: SECOND,
  second_subscription_cancel_failed: SECOND,
  // Not stopped yet, and the payment has to go back as well.
  second_subscription_cancel_failed_refund_due: { say: SECOND.say, todo: `${SECOND.todo} Refund this payment there.` },
  second_subscription_refund_due: { say: 'The coach was charged for a second plan we then stopped.', todo: 'Refund this payment in the Razorpay dashboard.' },
  amount_mismatch: WRONG_PRICE,
  currency_mismatch: WRONG_PRICE,
  unknown_plan: WRONG_PRICE,
  refund_full: REFUNDED,
  refund_full_not_current_payment: REFUNDED,
  refund_full_unverified: REFUNDED,
  refund_partial: REFUNDED,
  refund_partial_not_current_payment: REFUNDED,
  refund_partial_unverified: REFUNDED,
  payment_refunded: REFUNDED,
  dispute_lost: TAKEN_BACK,
  dispute_lost_not_current_payment: TAKEN_BACK,
  dispute_lost_unverified: TAKEN_BACK,
  unknown_subscription: NOT_EXPECTED,
  comped_with_subscription: NOT_EXPECTED,
  // The plan ended after a refund or a lost dispute, and stopping the subscription failed: flagWords says which.
  cancel_failed: TECHNICAL,
  stale: TECHNICAL,
  invalid: TECHNICAL,
  payment_of_another_workspace: TECHNICAL,
  refetch_disagrees: TECHNICAL,
  payment_not_captured: TECHNICAL,
  payment_not_of_subscription: TECHNICAL,
  subscription_mismatch: TECHNICAL,
  no_subscription_id: TECHNICAL,
  no_payment_id: TECHNICAL,
  dispute_not_lost: TECHNICAL,
  reconcile_period_behind: TECHNICAL,
  reconcile_cancel_unclear: TECHNICAL,
};

function flagWords(row: BillingListRow): FlagWords {
  if (row.reason === 'cancel_failed' && row.event_type?.startsWith('refund.')) {
    return {
      say: 'Razorpay told us a payment was refunded, but the cancel didn’t work.',
      todo: 'Cancel the subscription in the Razorpay dashboard. The refund went through.',
    };
  }
  if (row.reason === 'cancel_failed' && row.event_type?.startsWith('payment.dispute.')) return TAKEN_BACK;
  // A reason that is newer than this list: never an empty line.
  const reason = row.reason ?? '';
  return (Object.hasOwn(FLAG_WORDS, reason) ? FLAG_WORDS[reason] : undefined) ?? TECHNICAL;
}

/** "refund.processed" → "Refund". */
function eventNoun(type: string | null): string | null {
  if (!type) return null;
  if (type.startsWith('payment.dispute.')) return 'Dispute';
  return { refund: 'Refund', payment: 'Payment', subscription: 'Subscription' }[type.split('.')[0]!] ?? null;
}

const OUR_ERROR: Record<string, string> = {
  timeout: 'Timed out',
  razorpay_failed: 'Razorpay didn’t accept the request',
  wrong_key: 'The Razorpay key isn’t the right one',
  not_saved: 'It couldn’t be saved here',
};

type Body = Omit<RowView, 'key' | 'coach' | 'last' | 'note'> & { last: boolean; note?: string };

function body(row: BillingListRow, inDelete: boolean): Body {
  const check = row.can_check ? 'check' : null;
  const subscription = id('Subscription', row.subscription_id);
  switch (row.kind) {
    case 'cancel_failed':
      return {
        pill: 'Cancel didn’t work', tone: 'red', last: true, action: check, todo: CANCEL_THERE,
        say: ['The coach asked to cancel, but Razorpay still has the subscription. It may still charge.'],
        facts: [...time('Asked to cancel', row.happened_at), ...subscription, ...said('Why it failed', row.reason && 'Razorpay didn’t accept the request')],
      };
    case 'double_charge_two_subscriptions':
    case 'double_charge_one_subscription': {
      const two = row.kind === 'double_charge_two_subscriptions';
      const cancel = two && !row.subscription_ended;
      return {
        pill: 'Paid twice', tone: 'red', last: cancel, action: cancel ? check : null, say: ['Paid twice for the same time.'],
        todo: cancel ? 'Refund one payment and cancel one subscription in the Razorpay dashboard.'
          : two ? 'Refund one payment in the Razorpay dashboard.'
          : 'Refund one payment in the Razorpay dashboard. Don’t cancel the subscription.',
        facts: [...id('Payment to refund', row.payment_id), ...(cancel ? id('Subscription to cancel', row.subscription_id) : []), ...amount(row),
          ...time('Paid on', row.paid_at), ...id('The other payment', row.other_payment_id), ...time('Paid on', row.other_paid_at)],
        ...(cancel ? {} : { note: GOES_AWAY }),
      };
    }
    case 'deletion_blocked':
      return {
        pill: 'May still charge', tone: 'red', last: true, action: check, todo: CANCEL_THERE, facts: subscription,
        say: [row.plan_running ? 'Razorpay may still charge.' : 'This coach has no running plan here, but Razorpay may still charge.'],
      };
    case 'receipt_held': {
      const words = RECEIPT[row.reason ?? ''];
      return {
        pill: 'Receipt not sent', tone: 'tape', last: false, action: 'handle', note: HANDLE_RECEIPT,
        say: [words?.say ?? 'We held the receipt.'],
        todo: row.reason === 'double_charge' && !row.paid_twice_listed ? 'Ask a developer which payment to refund.' : words?.todo ?? null,
        facts: [...id('Payment', row.payment_id), ...(row.reason === 'date_unverified' ? subscription : []), ...amount(row)],
      };
    }
    case 'flagged': {
      const words = flagWords(row);
      return {
        pill: 'Please look', tone: 'tape', last: false, action: 'handle', note: HANDLE_EVENT, say: [words.say], todo: words.todo,
        facts: [...id('Payment', row.payment_id), ...subscription, ...said('Event', row.event_type)],
      };
    }
    case 'cancel_waiting':
      return {
        pill: 'Cancel not confirmed', tone: 'blue', last: true, action: check, todo: 'Press Check to ask now.',
        say: ['The coach asked to cancel. We don’t know yet if it worked.'],
        facts: [...time('Asked to cancel', row.happened_at), ...subscription],
      };
    case 'ended_not_saved':
      return {
        pill: 'Ended, not saved', tone: 'blue', last: true, action: check, todo: null, facts: subscription,
        say: ['Razorpay ended the subscription, but it isn’t saved here. Check to save it.'],
      };
    case 'not_found': {
      const right = 'Razorpay doesn’t know this subscription. We checked with the right account';
      return {
        pill: 'Razorpay doesn’t know it', tone: 'grey', last: true, action: check, todo: null, facts: subscription,
        // In the Delete coach window the time is in the line above. Once the hour is over there is no time to name.
        say: row.delete_allowed_until && !inDelete ? [`${right}: you can delete this coach until `, { at: row.delete_allowed_until, kind: 'time' }, '.']
          : row.delete_allowed_until || row.right_account ? [`${right}.`]
          : ['Razorpay doesn’t know this subscription. We can’t prove we asked the right account, so deleting this coach stays blocked. Ask a developer.'],
      };
    }
    case 'never_approved':
      return {
        pill: 'Never finished buying', tone: 'grey', last: true, action: check, todo: null,
        say: [`They started to buy a plan and never finished. Nothing was paid. It ends by itself ${row.ends_with_trial ? 'when the trial ends' : 'after 48 hours'}.`],
        facts: [...time('Started', row.happened_at), ...subscription],
      };
    case 'gave_up':
      return {
        pill: 'Ask a developer', tone: 'grey', last: row.can_check, action: check, todo: null,
        say: ['We tried 10 times to save something from Razorpay and stopped. Ask a developer.'],
        facts: [...said('What it was', eventNoun(row.event_type)), ...subscription, ...said('Our error', OUR_ERROR[row.reason ?? ''])],
      };
  }
}

export function rowView(row: BillingListRow, inDelete = false): RowView {
  const { last, note, ...rest } = body(row, inDelete);
  return { ...rest, key: rowKey(row), coach: coachName(row), last: last ? lastAnswer(row) : null, note: note ?? (rest.action === 'check' ? CHECK_NOTE : null) };
}

export type CheckAnswer = { answer: 'ended' | 'there' | 'not_found'; status: string | null; saved: boolean };

/** The ✓ line after a check. */
export function checkedMessage(coach: string, r: CheckAnswer): string {
  if (r.answer === 'not_found') return `${coach}: Razorpay doesn’t know it.`;
  if (r.answer === 'ended') return r.saved ? `${coach}: ended. Saved.` : `${coach}: Razorpay ended the subscription, but it isn’t saved here.`;
  // Nobody approved it, so it can't charge.
  if (r.status === 'created') return `${coach}: waiting for the coach (created).`;
  return `${coach}: ${withStatus('still there', r.status)}. It may still charge.`;
}

export const NOTE_MIN = 3;
export const NOTE_MAX = 500;

/** Why the note can't be saved, or null. The database checks the same. */
export function noteProblem(note: string): string | null {
  return note.trim().length < NOTE_MIN ? 'Write at least 3 letters.' : null;
}

/** Until when the Delete coach window may say yes: the first of the proofs to run out. */
export function deleteUntil(rows: readonly BillingListRow[]): string | null {
  return rows.reduce<string | null>((first, r) => (r.delete_allowed_until && (!first || r.delete_allowed_until < first) ? r.delete_allowed_until : first), null);
}
