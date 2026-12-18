/**
 * Coach billing in the admin site: shapes of the admin_billing_* functions (20261130200000_admin_billing_reads.sql),
 * their wording, the Coaches flags and the Overview counts. Limits and seats come from the database
 * (private.client_limit / private.seats_in_use); nothing here re-decides them.
 */
import type { Database } from '@caltracker/shared';
import type { PillTone } from '@/components/pill';

type Enums = Database['public']['Enums'];
export type BillingStatus = Enums['billing_status'];
export type BillingTier = Enums['billing_tier'];
export type BillingMarket = Enums['billing_market'];

/** A row of admin_billing_coaches. The generated types call every column non-null; these are the real nulls. */
export type BillingRow = {
  workspace_id: string;
  is_test: boolean;
  has_billing: boolean;
  status: BillingStatus | null;
  tier_code: BillingTier | null;
  interval: Enums['billing_interval'] | null;
  market: BillingMarket | null;
  market_flag: string | null;
  /** null = unlimited (comped). */
  client_limit: number | null;
  client_limit_override: number | null;
  active_clients: number;
  paused_clients: number;
  open_invites: number;
  seats_in_use: number;
  trial_ends_at: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  comp_reason: string | null;
  comp_until: string | null;
  pending_tier_code: BillingTier | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const TRIAL_ENDING_DAYS = 3;
const NEAR_LIMIT = 0.8;

const TIER_NAME: Record<BillingTier, string> = { free: 'Free', solo: 'Solo', pro: 'Pro', studio: 'Studio' };
const PLAN_ORDER = ['Trial', 'Free', 'Solo', 'Pro', 'Studio', 'Free access'] as const;

/** The plan the coach is on now: Trial, Free, Solo, Pro, Studio or Free access. Lapsed (and no billing row) is Free. */
export function planLabel(row: Pick<BillingRow, 'status' | 'tier_code'>): string {
  switch (row.status) {
    case 'comped':
      return 'Free access';
    case 'trialing':
      return 'Trial';
    case 'active':
    case 'past_due':
    case 'cancelled':
      return TIER_NAME[row.tier_code ?? 'free'];
    default:
      return 'Free';
  }
}

const STATUS_LABEL: Record<BillingStatus, string> = {
  trialing: 'Trial',
  free: 'Free',
  active: 'Paying',
  past_due: 'Payment failing',
  lapsed: 'Lapsed',
  cancelled: 'Cancelled',
  comped: 'Free access',
};

export function statusLabel(status: BillingStatus | null): string {
  return status ? STATUS_LABEL[status] : 'No billing row';
}

/** The line under the plan: the status when it says more than the plan does ("Payment failing", "Paying yearly"), then the market. */
export function planNote(row: Pick<BillingRow, 'status' | 'tier_code' | 'interval' | 'market'>): string {
  let status = statusLabel(row.status);
  if (row.status === 'active' && row.interval) status = `Paying ${row.interval === 'year' ? 'yearly' : 'monthly'}`;
  const parts = status === planLabel(row) ? [] : [status];
  parts.push(marketLabel(row.market));
  return parts.join(' · ');
}

export function marketLabel(market: BillingMarket | null): string {
  if (market === 'usd') return 'Pays in US dollars';
  if (market === 'inr') return 'Pays in rupees';
  return '—';
}

export function limitLabel(limit: number | null): string {
  return limit === null ? 'Unlimited' : String(limit);
}

/** "4 of 5": seats in use (active clients plus open invites) against the limit. */
export function seatsLabel(row: Pick<BillingRow, 'seats_in_use' | 'client_limit'>): string {
  return row.client_limit === null ? `${row.seats_in_use}, no limit` : `${row.seats_in_use} of ${row.client_limit}`;
}

/** "1 invite open · 2 paused", or '' when there are neither. */
export function seatsNote(row: Pick<BillingRow, 'open_invites' | 'paused_clients'>): string {
  const parts: string[] = [];
  if (row.open_invites > 0) parts.push(`${row.open_invites} invite${row.open_invites === 1 ? '' : 's'} open`);
  if (row.paused_clients > 0) parts.push(`${row.paused_clients} paused`);
  return parts.join(' · ');
}

/** "$29.50", "₹1,499" (whole amounts drop the decimals). */
export function moneyLabel(minor: number, currency: string): string {
  const major = minor / 100;
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: Number.isInteger(major) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(major);
}

export type BillingFlag = 'over_limit' | 'near_limit' | 'trial_ending' | 'paused';

export const FLAG_FILTERS: ReadonlyArray<{ key: BillingFlag; label: string }> = [
  { key: 'over_limit', label: 'Over limit' },
  { key: 'near_limit', label: 'Near limit' },
  { key: 'trial_ending', label: 'Trial ending' },
  { key: 'paused', label: 'Paused clients' },
];

export function parseFlag(param: string | string[] | undefined): BillingFlag | null {
  return FLAG_FILTERS.find((f) => f.key === param)?.key ?? null;
}

function trialEnding(row: BillingRow, now: Date): boolean {
  if (row.status !== 'trialing' || !row.trial_ends_at) return false;
  return Date.parse(row.trial_ends_at) <= now.getTime() + TRIAL_ENDING_DAYS * DAY_MS;
}

/**
 * What needs a look: over the limit (seats in use above it; with billing off nobody is paused, so this can happen),
 * near it (80% or more, at the limit included), a trial ending within 3 days (or ended but still a trial), paused clients.
 */
export function billingFlags(row: BillingRow, now: Date): BillingFlag[] {
  const flags: BillingFlag[] = [];
  const limit = row.client_limit;
  if (limit !== null) {
    if (row.seats_in_use > limit) flags.push('over_limit');
    else if (limit > 0 && row.seats_in_use >= NEAR_LIMIT * limit) flags.push('near_limit');
  }
  if (trialEnding(row, now)) flags.push('trial_ending');
  if (row.paused_clients > 0) flags.push('paused');
  return flags;
}

export function flagLabel(flag: BillingFlag, row: BillingRow, now: Date): string {
  switch (flag) {
    case 'over_limit':
      return 'Over limit';
    case 'near_limit':
      return 'Near limit';
    case 'paused':
      return `${row.paused_clients} paused`;
    case 'trial_ending': {
      const left = row.trial_ends_at ? Date.parse(row.trial_ends_at) - now.getTime() : 0;
      if (left <= 0) return 'Trial ended';
      const days = Math.round(left / DAY_MS);
      if (days === 0) return 'Trial ends today';
      return `Trial ends in ${days} day${days === 1 ? '' : 's'}`;
    }
  }
}

export type BillingCounts = {
  byPlan: Array<{ label: string; count: number }>;
  trialsActive: number;
  trialsEnding: number;
  /** Past the end date and still on trial; counted inside trialsEnding too. */
  trialsEnded: number;
  nearLimit: number;
  overLimit: number;
  pausedClients: number;
};

export function billingCounts(rows: readonly BillingRow[], now: Date): BillingCounts {
  const byPlan = PLAN_ORDER.map((label) => ({ label, count: rows.filter((r) => planLabel(r) === label).length }));
  const flagged = (f: BillingFlag) => rows.filter((r) => billingFlags(r, now).includes(f)).length;
  return {
    byPlan,
    trialsActive: rows.filter((r) => r.status === 'trialing' && (!r.trial_ends_at || Date.parse(r.trial_ends_at) > now.getTime())).length,
    trialsEnding: flagged('trial_ending'),
    trialsEnded: rows.filter((r) => r.status === 'trialing' && !!r.trial_ends_at && Date.parse(r.trial_ends_at) <= now.getTime()).length,
    nearLimit: flagged('near_limit'),
    overLimit: flagged('over_limit'),
    pausedClients: rows.reduce((n, r) => n + r.paused_clients, 0),
  };
}

/** A billing event's result: processed, failed with an error, or not processed yet. */
export function eventResult(e: { processed_at: string | null; error: string | null }): { label: string; tone: PillTone } {
  if (e.processed_at) return { label: 'Processed', tone: 'lime' };
  if (e.error) return { label: 'Error', tone: 'tape' };
  return { label: 'Waiting', tone: 'blue' };
}

export type BillingPayment = {
  amount_minor: number;
  currency: string;
  status: string;
  is_test: boolean;
  paid_at: string | null;
  created_at: string;
};

/**
 * Last 30 days, test workspaces left out unless Show test accounts is on: money received (captured) per currency, how many payments, how many failed.
 * (MRR, fees and GST come with payments going live.)
 */
export function paymentsSummary(rows: readonly BillingPayment[], now: Date, showTest = false) {
  const since = now.getTime() - 30 * DAY_MS;
  const recent = rows.filter((p) => (showTest || !p.is_test) && Date.parse(p.paid_at ?? p.created_at) >= since);
  const received = new Map<string, number>();
  for (const p of recent) {
    if (p.status === 'captured') received.set(p.currency, (received.get(p.currency) ?? 0) + p.amount_minor);
  }
  return {
    received: [...received].map(([currency, minor]) => ({ currency, minor })).sort((a, b) => a.currency.localeCompare(b.currency)),
    payments: recent.filter((p) => p.status === 'captured').length,
    failed: recent.filter((p) => p.status === 'failed').length,
  };
}

/** One CSV cell: quoted when needed; text a spreadsheet could run as a formula gets a leading '. */
function csvCell(value: string | number | null): string {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  // Leading = + - @ (also after spaces), | or %, tab or CR could make a spreadsheet run the cell.
  const safe = /^(\s*[=+\-@]|[|%\t\r])/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The same page with one search param set (or removed, when value is null); the others kept. */
export function withParam(path: string, params: Record<string, string | string[] | undefined>, key: string, value: string | null): string {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (k === key || v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) next.append(k, one);
  }
  if (value !== null) next.set(key, value);
  const qs = next.toString();
  return qs ? `${path}?${qs}` : path;
}

/** RFC 4180 CSV with CRLF line ends. */
export function toCsv(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number | null>>): string {
  return [header, ...rows].map((r) => `${r.map(csvCell).join(',')}\r\n`).join('');
}
