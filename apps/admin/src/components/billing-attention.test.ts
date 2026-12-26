import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { BillingListRow } from '@/lib/billing-list';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/app/(admin)/billing/actions', () => ({ checkSubscription: vi.fn(), markHandled: vi.fn() }));

import { BillingAttention } from './billing-attention';
import { BillingRow } from './billing-row';

const ROW: BillingListRow = {
  kind: 'cancel_failed', workspace_id: 'w1', workspace_name: 'Harbour Fitness', happened_at: '2026-12-24T18:05:00Z', reason: 'still active at Razorpay',
  event_type: null, subscription_id: 'sub_1', subscription_ended: false, payment_id: null, paid_at: null, amount_minor: null, currency: null,
  other_payment_id: null, other_paid_at: null, last_answer: 'there', last_status: 'active', last_answered_at: '2026-12-26T06:10:00Z',
  delete_allowed_until: null, right_account: false, paid_twice_listed: false, ends_with_trial: false, plan_running: false, can_check: true, handle_kind: null, handle_id: null,
};
const FLAG: BillingListRow = {
  ...ROW, kind: 'flagged', workspace_id: null, workspace_name: null, reason: 'unknown_payment', event_type: 'payment.captured', subscription_id: null,
  payment_id: 'pay_19', last_answer: null, last_status: null, last_answered_at: null, can_check: false, handle_kind: 'event', handle_id: 'e1',
};

const panel = (rows: BillingListRow[] | null) => renderToStaticMarkup(createElement(BillingAttention, { rows }));

describe('the panel', () => {
  it('nothing to do: says so, without the sentence about the buttons or a count', () => {
    const html = panel([]);
    expect(html).toContain('Nothing needs you.');
    expect(html).toContain('We check with Razorpay once a day, about 25 of each kind.');
    expect(html).not.toContain('Press “Check with Razorpay”');
  });

  it('not loaded: an error, never "Nothing needs you."', () => {
    const html = panel(null);
    expect(html).toContain('We couldn’t load this list. Reload the page to try again.');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('Nothing needs you.');
  });

  it('counts the rows', () => {
    expect(panel([ROW, FLAG])).toMatch(/Needs attention<\/h2><span[^>]*>2</);
  });
});

describe('a row', () => {
  /** What shows while closed, and what only shows once opened. */
  const parts = (row: BillingListRow, inDelete = false) => {
    const html = renderToStaticMarkup(createElement(BillingRow, { row, inDelete, onDone: vi.fn() }));
    const [closed = '', opened = ''] = html.split('</summary>');
    return { closed, opened };
  };

  it('is closed at first and shows its ids only when opened', () => {
    const { closed, opened } = parts(ROW);
    expect(closed).not.toMatch(/<details[^>]* open/);
    expect(closed).toContain('Harbour Fitness');
    expect(closed).not.toContain('sub_1');
    expect(opened).toContain('sub_1');
    expect(opened).toContain('aria-label="Copy sub_1"');
  });

  it('is open in the Delete coach window', () => {
    expect(parts(ROW, true).closed).toMatch(/<details[^>]* open/);
  });

  it('has one button: check, or mark handled', () => {
    expect(parts(ROW).opened).toContain('Check with Razorpay');
    expect(parts(ROW).opened).not.toContain('Mark handled');
    expect(parts(FLAG).opened).toContain('Mark handled');
    expect(parts(FLAG).opened).not.toContain('Check with Razorpay');
  });

  it('a payment of no coach we know: the row stays, without a subscription line', () => {
    const { closed, opened } = parts(FLAG);
    expect(closed).toContain('Coach not known');
    expect(opened).toContain('pay_19');
    expect(opened).not.toContain('Subscription');
  });
});
