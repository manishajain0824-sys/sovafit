// Qualification cases for coach referrals. The database job (a later PR) mirrors these rows in pgTAP so TypeScript
// and SQL cannot drift apart.
import type { ReferredPayment, ReferredQualification } from '../../src/billing/referrals';
import type { BillingStatus } from '../../src/billing/trial';

export const payment = (over: Partial<ReferredPayment> & Pick<ReferredPayment, 'id' | 'capturedAt'>): ReferredPayment => ({
  interval: 'monthly',
  amountMinor: 149900,
  listAmountMinor: 149900,
  promoCode: null,
  refundedByCustomer: false,
  dispute: null,
  ...over,
});

const first = payment({ id: 'p1', capturedAt: '2027-01-01T00:00:00Z' });
const second = payment({ id: 'p2', capturedAt: '2027-02-01T00:00:00Z' });
const yearly = payment({ id: 'y1', interval: 'yearly', capturedAt: '2027-01-01T00:00:00Z' });

export const QUALIFICATION_CASES: {
  name: string;
  payments: ReferredPayment[];
  status: BillingStatus;
  now: string;
  expected: ReferredQualification;
}[] = [
  { name: 'no payment yet', payments: [], status: 'trialing', now: '2027-01-01T00:00:00Z', expected: { kind: 'signed_up' } },
  { name: 'one monthly payment', payments: [first], status: 'active', now: '2027-03-01T00:00:00Z', expected: { kind: 'paid_once' } },
  {
    name: 'second payment, one second before 14 days',
    payments: [first, second],
    status: 'active',
    now: '2027-02-14T23:59:59Z',
    expected: { kind: 'waiting', eligibleAt: '2027-02-15T00:00:00.000Z', blocked: null },
  },
  { name: 'second payment plus 14 days', payments: [second, first], status: 'active', now: '2027-02-15T00:00:00Z', expected: { kind: 'qualified', eligibleAt: '2027-02-15T00:00:00.000Z' } },
  {
    name: 'invited coach not paying when the wait ends',
    payments: [first, second],
    status: 'past_due',
    now: '2027-03-01T00:00:00Z',
    expected: { kind: 'waiting', eligibleAt: '2027-02-15T00:00:00.000Z', blocked: 'not_paying' },
  },
  { name: 'duplicate charged event counts once', payments: [first, first], status: 'active', now: '2027-03-01T00:00:00Z', expected: { kind: 'paid_once' } },
  {
    name: 'promo and discounted payments never count',
    payments: [first, { ...second, promoCode: 'X' }, payment({ id: 'p3', capturedAt: '2027-03-01T00:00:00Z', amountMinor: 100 })],
    status: 'active',
    now: '2027-05-01T00:00:00Z',
    expected: { kind: 'paid_once' },
  },
  {
    name: 'yearly, 44 days in',
    payments: [yearly],
    status: 'active',
    now: '2027-02-14T00:00:00Z',
    expected: { kind: 'waiting', eligibleAt: '2027-02-15T00:00:00.000Z', blocked: null },
  },
  { name: 'yearly, 45 days in', payments: [yearly], status: 'active', now: '2027-02-15T00:00:00Z', expected: { kind: 'qualified', eligibleAt: '2027-02-15T00:00:00.000Z' } },
  {
    name: 'one monthly then yearly waits 45 days from the yearly payment',
    payments: [first, payment({ id: 'y2', interval: 'yearly', capturedAt: '2027-02-01T00:00:00Z' })],
    status: 'active',
    now: '2027-02-15T00:00:00Z',
    expected: { kind: 'waiting', eligibleAt: '2027-03-18T00:00:00.000Z', blocked: null },
  },
  {
    name: 'both routes: the earlier one wins',
    payments: [first, second, payment({ id: 'y3', interval: 'yearly', capturedAt: '2027-02-10T00:00:00Z' })],
    status: 'active',
    now: '2027-02-15T00:00:00Z',
    expected: { kind: 'qualified', eligibleAt: '2027-02-15T00:00:00.000Z' },
  },
  {
    name: 'a plan change between the two monthly payments still counts',
    payments: [first, { ...second, amountMinor: 299900, listAmountMinor: 299900 }],
    status: 'active',
    now: '2027-02-15T00:00:00Z',
    expected: { kind: 'qualified', eligibleAt: '2027-02-15T00:00:00.000Z' },
  },
  { name: 'customer refund voids', payments: [first, { ...second, refundedByCustomer: true }], status: 'active', now: '2027-03-01T00:00:00Z', expected: { kind: 'void', reason: 'refund' } },
  { name: 'open dispute voids', payments: [{ ...first, dispute: 'open' }, second], status: 'active', now: '2027-03-01T00:00:00Z', expected: { kind: 'void', reason: 'dispute' } },
  { name: 'lost dispute voids', payments: [first, { ...second, dispute: 'lost' }], status: 'active', now: '2027-03-01T00:00:00Z', expected: { kind: 'void', reason: 'dispute' } },
  { name: 'a won dispute does not void', payments: [first, { ...second, dispute: 'won' }], status: 'active', now: '2027-02-15T00:00:00Z', expected: { kind: 'qualified', eligibleAt: '2027-02-15T00:00:00.000Z' } },
  { name: 'a payment dated after now is ignored', payments: [first, second], status: 'active', now: '2027-01-20T00:00:00Z', expected: { kind: 'paid_once' } },
];
