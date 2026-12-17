import { describe, expect, it } from 'vitest';
import {
  billingCounts,
  billingFlags,
  eventResult,
  flagLabel,
  limitLabel,
  marketLabel,
  moneyLabel,
  parseFlag,
  paymentsSummary,
  planLabel,
  planNote,
  seatsLabel,
  seatsNote,
  statusLabel,
  toCsv,
  withParam,
  type BillingPayment,
  type BillingRow,
} from './billing';

const now = new Date('2026-12-10T12:00:00Z');
const day = 24 * 60 * 60 * 1000;
const inDays = (n: number) => new Date(now.getTime() + n * day).toISOString();

const row = (o: Partial<BillingRow> = {}): BillingRow => ({
  workspace_id: 'ws-1',
  is_test: false,
  has_billing: true,
  status: 'trialing',
  tier_code: 'free',
  interval: null,
  market: 'usd',
  market_flag: null,
  client_limit: 15,
  client_limit_override: null,
  active_clients: 0,
  paused_clients: 0,
  open_invites: 0,
  seats_in_use: 0,
  trial_ends_at: null,
  current_period_end: null,
  cancel_at_period_end: false,
  comp_reason: null,
  comp_until: null,
  pending_tier_code: null,
  ...o,
});

describe('planLabel', () => {
  it('names the plan the coach is on', () => {
    expect(planLabel(row({ status: 'comped' }))).toBe('Free access');
    expect(planLabel(row({ status: 'trialing' }))).toBe('Trial');
    expect(planLabel(row({ status: 'free' }))).toBe('Free');
    expect(planLabel(row({ status: 'lapsed', tier_code: 'pro' }))).toBe('Free');
    expect(planLabel(row({ status: 'active', tier_code: 'solo' }))).toBe('Solo');
    expect(planLabel(row({ status: 'past_due', tier_code: 'pro' }))).toBe('Pro');
    expect(planLabel(row({ status: 'cancelled', tier_code: 'studio' }))).toBe('Studio');
  });
  it('a workspace with no billing row is on Free', () => {
    expect(planLabel(row({ has_billing: false, status: null }))).toBe('Free');
  });
});

describe('labels', () => {
  it('status in plain words', () => {
    expect(['trialing', 'free', 'active', 'past_due', 'lapsed', 'cancelled', 'comped', null].map((s) => statusLabel(s as BillingRow['status'])))
      .toEqual(['Trial', 'Free', 'Paying', 'Payment failing', 'Lapsed', 'Cancelled', 'Free access', 'No billing row']);
  });
  it('market and limit', () => {
    expect(marketLabel('usd')).toBe('Pays in US dollars');
    expect(marketLabel('inr')).toBe('Pays in rupees');
    expect(marketLabel(null)).toBe('—');
    expect(limitLabel(15)).toBe('15');
    expect(limitLabel(null)).toBe('Unlimited');
  });
  it('money from minor units', () => {
    expect(moneyLabel(149900, 'INR')).toBe('₹1,499');
    expect(moneyLabel(2950, 'USD')).toBe('$29.50');
  });
});

describe('billingFlags', () => {
  it('nothing to flag', () => {
    expect(billingFlags(row({ seats_in_use: 3 }), now)).toEqual([]);
  });
  it('near the limit from 80%, at the limit included', () => {
    expect(billingFlags(row({ seats_in_use: 12 }), now)).toEqual(['near_limit']);
    expect(billingFlags(row({ seats_in_use: 15 }), now)).toEqual(['near_limit']);
    expect(billingFlags(row({ seats_in_use: 11 }), now)).toEqual([]);
  });
  it('over the limit (billing off pauses nobody, so seats can pass the limit)', () => {
    expect(billingFlags(row({ seats_in_use: 16 }), now)).toEqual(['over_limit']);
  });
  it('comped (unlimited) is never near or over', () => {
    expect(billingFlags(row({ status: 'comped', client_limit: null, seats_in_use: 99 }), now)).toEqual([]);
  });
  it('a zero limit with nobody is not flagged; with anyone it is over', () => {
    expect(billingFlags(row({ client_limit: 0, seats_in_use: 0 }), now)).toEqual([]);
    expect(billingFlags(row({ client_limit: 0, seats_in_use: 1 }), now)).toEqual(['over_limit']);
  });
  it('trial ending within 3 days, or already ended but still trialing', () => {
    expect(billingFlags(row({ trial_ends_at: inDays(3) }), now)).toEqual(['trial_ending']);
    expect(billingFlags(row({ trial_ends_at: inDays(-1) }), now)).toEqual(['trial_ending']);
    expect(billingFlags(row({ trial_ends_at: inDays(3.5) }), now)).toEqual([]);
    expect(billingFlags(row({ trial_ends_at: null }), now)).toEqual([]);
    expect(billingFlags(row({ status: 'active', trial_ends_at: inDays(1) }), now)).toEqual([]);
  });
  it('paused clients', () => {
    expect(billingFlags(row({ paused_clients: 2, seats_in_use: 16 }), now)).toEqual(['over_limit', 'paused']);
  });
});

describe('flagLabel', () => {
  it('says what is wrong', () => {
    expect(flagLabel('over_limit', row(), now)).toBe('Over limit');
    expect(flagLabel('near_limit', row(), now)).toBe('Near limit');
    expect(flagLabel('paused', row({ paused_clients: 2 }), now)).toBe('2 paused');
  });
  it('trial: days left, today, or ended', () => {
    expect(flagLabel('trial_ending', row({ trial_ends_at: inDays(2) }), now)).toBe('Trial ends in 2 days');
    expect(flagLabel('trial_ending', row({ trial_ends_at: inDays(0.6) }), now)).toBe('Trial ends in 1 day');
    expect(flagLabel('trial_ending', row({ trial_ends_at: inDays(0.2) }), now)).toBe('Trial ends today');
    expect(flagLabel('trial_ending', row({ trial_ends_at: inDays(-2) }), now)).toBe('Trial ended');
  });
});

describe('parseFlag', () => {
  it('accepts the four flags only', () => {
    expect(parseFlag('near_limit')).toBe('near_limit');
    expect(parseFlag('nope')).toBeNull();
    expect(parseFlag(['paused'])).toBeNull();
    expect(parseFlag(undefined)).toBeNull();
  });
});

describe('billingCounts', () => {
  it('counts plans in a fixed order, trials, limits and paused clients', () => {
    const rows = [
      row({ trial_ends_at: inDays(10), seats_in_use: 12 }),
      row({ trial_ends_at: inDays(1) }),
      row({ status: 'active', tier_code: 'pro', client_limit: 30, seats_in_use: 31, paused_clients: 1 }),
      row({ status: 'comped', client_limit: null, paused_clients: 0 }),
      row({ status: 'free', client_limit: 5, paused_clients: 2 }),
    ];
    expect(billingCounts(rows, now)).toEqual({
      byPlan: [
        { label: 'Trial', count: 2 },
        { label: 'Free', count: 1 },
        { label: 'Solo', count: 0 },
        { label: 'Pro', count: 1 },
        { label: 'Studio', count: 0 },
        { label: 'Free access', count: 1 },
      ],
      trialsActive: 2,
      trialsEnding: 1,
      trialsEnded: 0,
      nearLimit: 1,
      overLimit: 1,
      pausedClients: 3,
    });
  });
  it('a trial that has ended is not active', () => {
    const ended = billingCounts([row({ trial_ends_at: inDays(-1) })], now);
    expect(ended.trialsActive).toBe(0);
    expect(ended.trialsEnded).toBe(1);
  });
});

describe('eventResult', () => {
  it('processed, error or waiting', () => {
    expect(eventResult({ processed_at: '2026-12-01T00:00:00Z', error: null })).toEqual({ label: 'Processed', tone: 'lime' });
    expect(eventResult({ processed_at: null, error: 'bad amount' })).toEqual({ label: 'Error', tone: 'tape' });
    expect(eventResult({ processed_at: null, error: null })).toEqual({ label: 'Waiting', tone: 'blue' });
  });
});

describe('paymentsSummary', () => {
  const pay = (o: Partial<BillingPayment>): BillingPayment => ({
    amount_minor: 2900,
    currency: 'USD',
    status: 'captured',
    is_test: false,
    paid_at: inDays(-2),
    created_at: inDays(-2),
    ...o,
  });
  it('received per currency in the last 30 days, and failed payments; test workspaces left out', () => {
    expect(paymentsSummary([
      pay({}),
      pay({ amount_minor: 3900 }),
      pay({ currency: 'INR', amount_minor: 149900 }),
      pay({ status: 'failed' }),
      pay({ is_test: true }),
      pay({ paid_at: inDays(-40), created_at: inDays(-40) }),
    ], now)).toEqual({ received: [{ currency: 'INR', minor: 149900 }, { currency: 'USD', minor: 6800 }], payments: 3, failed: 1 });
  });
  it('counts test workspaces when Show test accounts is on', () => {
    expect(paymentsSummary([pay({}), pay({ is_test: true })], now, true).payments).toBe(2);
    expect(paymentsSummary([pay({}), pay({ is_test: true })], now, false).payments).toBe(1);
  });
});

describe('toCsv', () => {
  it('quotes commas, quotes and new lines, CRLF line ends', () => {
    expect(toCsv(['a', 'b'], [['x,y', 'say "hi"'], ['line\nbreak', null], [3, '']])).toBe(
      'a,b\r\n"x,y","say ""hi"""\r\n"line\nbreak",\r\n3,\r\n',
    );
  });
  it('stops spreadsheet formulas', () => {
    expect(toCsv(['v'], [['=SUM(A1)'], ['+1'], ['-2'], ['@x'], ['\tx']])).toBe("v\r\n'=SUM(A1)\r\n'+1\r\n'-2\r\n'@x\r\n'\tx\r\n");
  });
  it('stops formulas hidden behind spaces, and | or % at the start', () => {
    expect(toCsv(['v'], [[' =1'], ['  @x'], ['|cmd'], ['%0A'], ['ok =1']])).toBe("v\r\n' =1\r\n'  @x\r\n'|cmd\r\n'%0A\r\nok =1\r\n");
  });
  it('numbers are written as they are', () => {
    expect(toCsv(['n'], [[-5]])).toBe('n\r\n-5\r\n');
  });
});

describe('seats', () => {
  it('seats in use against the limit', () => {
    expect(seatsLabel(row({ seats_in_use: 4, client_limit: 5 }))).toBe('4 of 5');
    expect(seatsLabel(row({ seats_in_use: 2, client_limit: null }))).toBe('2, no limit');
  });
  it('the note names open invites and paused clients, only when there are some', () => {
    expect(seatsNote(row({ active_clients: 3 }))).toBe('');
    expect(seatsNote(row({ open_invites: 1, paused_clients: 2 }))).toBe('1 invite open · 2 paused');
    expect(seatsNote(row({ open_invites: 2 }))).toBe('2 invites open');
  });
});

describe('withParam', () => {
  it('sets or clears one param and keeps the others', () => {
    expect(withParam('/coaches', { test: '1', flag: 'paused' }, 'flag', 'near_limit')).toBe('/coaches?test=1&flag=near_limit');
    expect(withParam('/coaches', { test: '1', flag: 'paused' }, 'flag', null)).toBe('/coaches?test=1');
    expect(withParam('/coaches', { flag: 'paused', x: undefined }, 'flag', null)).toBe('/coaches');
  });
});

describe('planNote', () => {
  it('status only when it adds something, then the market', () => {
    expect(planNote(row({ status: 'trialing' }))).toBe('Pays in US dollars');
    expect(planNote(row({ status: 'past_due', tier_code: 'pro', market: 'inr' }))).toBe('Payment failing · Pays in rupees');
    expect(planNote(row({ status: 'active', tier_code: 'solo', interval: 'year' }))).toBe('Paying yearly · Pays in US dollars');
    expect(planNote(row({ status: 'lapsed' }))).toBe('Lapsed · Pays in US dollars');
  });
});
