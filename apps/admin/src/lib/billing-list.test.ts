import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkedMessage, deleteUntil, FLAG_WORDS, keepPlaces, noteProblem, rowKey, rowView, type BillingListKind, type BillingListRow, type Words } from './billing-list';

const AT = '2026-12-24T18:05:00Z';
const make = (kind: BillingListKind, o: Partial<BillingListRow> = {}): BillingListRow => ({
  kind, workspace_id: 'w', workspace_name: 'Harbour Fitness', happened_at: AT, reason: null, event_type: null, subscription_id: 'sub_1', subscription_ended: false,
  payment_id: null, paid_at: null, amount_minor: null, currency: null, other_payment_id: null, other_paid_at: null, last_answer: null, last_status: null,
  last_answered_at: null, delete_allowed_until: null, right_account: false, paid_twice_listed: false, ends_with_trial: false, plan_running: false, can_check: false, handle_kind: null, handle_id: null, ...o,
});
const text = (w: Words | null) => w?.map((p) => (typeof p === 'string' ? p : `<${p.kind}>`)).join('') ?? null;
const facts = (r: BillingListRow) => rowView(r).facts.map((f) => `${f.label}: ${'id' in f ? f.id : text(f.words)}`);
const paid = { payment_id: 'pay_1', paid_at: AT, amount_minor: 3900, currency: 'USD', other_payment_id: 'pay_2', other_paid_at: AT };

describe('billing list words', () => {
  it('a failed cancel says what to do, why, and the last answer', () => {
    const r = make('cancel_failed', { reason: 'still active at Razorpay', can_check: true, last_answer: 'there', last_status: 'active', last_answered_at: AT });
    expect(rowView(r)).toMatchObject({ pill: 'Cancel didn’t work', tone: 'red', action: 'check', todo: 'Cancel it in the Razorpay dashboard, then press Check.' });
    expect(text(rowView(r).last)).toBe('Still there (active) · <datetime>');
    expect(facts(r)).toEqual(['Asked to cancel: <datetime>', 'Subscription: sub_1', 'Why it failed: Razorpay didn’t accept the request']);
    expect(facts({ ...r, reason: null })).not.toContain('Why it failed: Razorpay didn’t accept the request');
  });

  it('paid twice: two subscriptions, one of them ended, and one subscription', () => {
    const two = make('double_charge_two_subscriptions', { ...paid, can_check: true });
    expect(facts(two)).toEqual(['Payment to refund: pay_1', 'Subscription to cancel: sub_1', 'Amount: $39', 'Paid on: <datetime>', 'The other payment: pay_2', 'Paid on: <datetime>']);
    expect(rowView(two)).toMatchObject({ action: 'check', todo: 'Refund one payment and cancel one subscription in the Razorpay dashboard.' });
    const ended = { ...two, subscription_ended: true };
    expect(rowView(ended)).toMatchObject({ action: null, last: null, todo: 'Refund one payment in the Razorpay dashboard.', note: 'This row goes away when the payment is refunded.' });
    expect(facts(ended).join()).not.toContain('Subscription to cancel');
    expect(rowView(make('double_charge_one_subscription', paid))).toMatchObject({ action: null, todo: 'Refund one payment in the Razorpay dashboard. Don’t cancel the subscription.' });
  });

  it('an unknown subscription leaves out its line, never the row', () => {
    const r = make('double_charge_two_subscriptions', { ...paid, subscription_id: null });
    expect(facts(r)[0]).toBe('Payment to refund: pay_1');
    expect(facts(r).join()).not.toContain('Subscription');
    expect(facts(make('receipt_held', { reason: 'date_unverified', payment_id: 'pay_1', subscription_id: null }))).toEqual(['Payment: pay_1']);
  });

  it('a held receipt points to the Paid twice row only when there is one', () => {
    const r = make('receipt_held', { ...paid, reason: 'double_charge', handle_kind: 'receipt', paid_twice_listed: true });
    expect(rowView(r)).toMatchObject({ action: 'handle', note: '“Mark handled” doesn’t send the receipt.', last: null });
    expect(rowView(r).todo).toContain('The Paid twice row shows which.');
    expect(rowView({ ...r, paid_twice_listed: false }).todo).toBe('Ask a developer which payment to refund.');
    expect(facts(r)).toEqual(['Payment: pay_1', 'Amount: $39']);
    expect(facts({ ...r, reason: 'date_unverified' })).toContain('Subscription: sub_1');
  });

  it('flagged events have their own sentence; a reason we don’t know gets the technical words', () => {
    const say = (reason: string, event_type: string) => rowView(make('flagged', { reason, event_type }));
    expect(text(say('charge_after_cancel', 'subscription.charged').say)).toBe('Razorpay told us it charged this coach after the plan was cancelled.');
    expect(text(say('cancel_failed', 'refund.processed').say)).toContain('was refunded, but the cancel didn’t work');
    expect(text(say('cancel_failed', 'payment.dispute.lost').say)).toBe('The coach’s bank took a payment back.');
    for (const reason of ['brand_new_reason', 'other', 'toString']) {
      expect(text(say(reason, 'subscription.charged').say)).toBe('What Razorpay told us doesn’t fit what we saved.');
      expect(say(reason, 'subscription.charged').todo).toBe('Ask a developer before you press Mark handled.');
    }
    expect(say('charge_after_cancel_check_date', 'subscription.cancelled').todo).toBe('Compare both dates in the Razorpay dashboard. If the payment came after the cancel date, refund it there.');
    expect(say('second_subscription', 'subscription.charged')).toMatchObject({ todo: 'Look in the Razorpay dashboard and cancel the one that isn’t needed.', action: 'handle', note: '“Mark handled” doesn’t refund or cancel anything.' });
    expect(rowView(make('flagged', { reason: 'unknown_payment', workspace_name: null })).coach).toBe('Coach not known');
  });

  it('every reason the database and the server functions write has its own entry', () => {
    const root = join(__dirname, '../../../..');
    const read = (path: string) => readFileSync(join(root, path), 'utf8');
    const migrations = join(root, 'supabase/migrations');
    // The newest billing_apply is the one in force.
    const apply = readdirSync(migrations).filter((f) => f.endsWith('.sql')).sort().map((f) => read(`supabase/migrations/${f}`))
      .filter((sql) => /create or replace function private\.billing_apply\(/.test(sql)).at(-1)!;
    const functions = read('supabase/functions/billing-webhook/index.ts') + read('supabase/functions/billing-retry/index.ts');
    const found = new Set<string>();
    for (const [, reason] of apply.matchAll(/v_(?:reason|flag) := (?:coalesce\(v_flag, )?'([a-z_]+)'/g)) found.add(reason!);
    for (const line of functions.split('\n').filter((l) => /markIgnored\(|flagEvent\(|mismatch = /.test(l))) {
      for (const [, reason] of line.matchAll(/'([a-z]+(?:_[a-z]+)+)'/g)) found.add(reason!);
    }
    for (const intent of ['refund_full', 'refund_partial', 'dispute_lost']) {
      for (const verdict of ['', '_not_current_payment', '_unverified']) found.add(intent + verdict);
    }
    expect(Object.keys(FLAG_WORDS).filter((reason) => !found.has(reason))).toEqual([]);
    expect([...found].filter((reason) => !Object.hasOwn(FLAG_WORDS, reason))).toEqual([]);
    for (const { say, todo } of Object.values(FLAG_WORDS)) expect(say && todo).toBeTruthy();
  });

  it('a second subscription beside a running plan: never "no running plan here"', () => {
    const r = make('deletion_blocked', { can_check: true });
    expect(text(rowView(r).say)).toBe('This coach has no running plan here, but Razorpay may still charge.');
    expect(text(rowView({ ...r, plan_running: true }).say)).toBe('Razorpay may still charge.');
  });

  it('not found: until when, right account but no longer, and not proven', () => {
    const r = make('not_found', { right_account: true, delete_allowed_until: AT, last_answer: 'not_found', last_answered_at: AT });
    expect(text(rowView(r).say)).toBe('Razorpay doesn’t know this subscription. We checked with the right account: you can delete this coach until <time>.');
    const short = 'Razorpay doesn’t know this subscription. We checked with the right account.';
    expect(text(rowView(r, true).say)).toBe(short);
    expect(text(rowView({ ...r, delete_allowed_until: null }).say)).toBe(short);
    expect(text(rowView({ ...r, delete_allowed_until: null, right_account: false }).say)).toContain('We can’t prove we asked the right account');
  });

  it('never finished buying ends after 48 hours, or with the trial', () => {
    const r = make('never_approved', { last_answer: 'there', last_status: 'created', last_answered_at: AT });
    expect(text(rowView(r).say)).toContain('It ends by itself after 48 hours.');
    expect(text(rowView({ ...r, ends_with_trial: true }).say)).toContain('It ends by itself when the trial ends.');
    expect(text(rowView(r).last)).toBe('Waiting for the coach (created) · <datetime>');
  });

  it('a given-up event says what it was and our own error', () => {
    const r = make('gave_up', { event_type: 'refund.processed', reason: 'timeout', can_check: true });
    expect(facts(r)).toEqual(['What it was: Refund', 'Subscription: sub_1', 'Our error: Timed out']);
    expect(facts({ ...r, reason: 'other', event_type: 'payment.dispute.lost' })).toEqual(['What it was: Dispute', 'Subscription: sub_1']);
    expect(text(rowView(r).last)).toBe('None yet');
  });
});

describe('after a check', () => {
  it('says what Razorpay answered', () => {
    const say = (o: Partial<Parameters<typeof checkedMessage>[1]>) => checkedMessage('Harbour Fitness', { answer: 'there', status: null, saved: false, ...o });
    expect(say({ status: 'active' })).toBe('Harbour Fitness: still there (active). It may still charge.');
    expect(say({ status: 'other' })).toBe('Harbour Fitness: still there. It may still charge.');
    expect(say({ status: 'created' })).not.toContain('charge');
    expect(say({ answer: 'ended', saved: true })).toBe('Harbour Fitness: ended. Saved.');
    expect(say({ answer: 'ended' })).toContain('isn’t saved here');
    expect(say({ answer: 'not_found' })).toBe('Harbour Fitness: Razorpay doesn’t know it.');
  });

  it('a row whose kind changed keeps its place; a new one comes after its neighbour', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((s) => make('cancel_failed', { subscription_id: s })) as [BillingListRow, BillingListRow, BillingListRow];
    const moved = { ...a, kind: 'not_found' as const };
    expect(keepPlaces([a, b, c].map(rowKey), [b, c, moved])).toEqual([moved, b, c]);
    expect(keepPlaces([a, c].map(rowKey), [a, b, c])).toEqual([a, b, c]);
    expect(keepPlaces([b].map(rowKey), [a, b])).toEqual([a, b]);
    expect(keepPlaces([a, b].map(rowKey), [b])).toEqual([b]);
  });
});

it('the note needs 3 letters, spaces not counted', () => {
  expect(noteProblem(' ok ')).toBe('Write at least 3 letters.');
  expect(noteProblem('done')).toBeNull();
});

it('a deletion is open until the first proof runs out', () => {
  expect(deleteUntil([])).toBeNull();
  expect(deleteUntil([make('not_found', { delete_allowed_until: '2026-12-26T12:00:00Z' }), make('not_found', { delete_allowed_until: '2026-12-26T11:42:00Z' })])).toBe('2026-12-26T11:42:00Z');
});
