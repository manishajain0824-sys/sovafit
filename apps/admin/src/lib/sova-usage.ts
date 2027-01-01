/**
 * The Sova use page (drawing admin-usage-v2, 1 Jan 2027): this UTC month's uses and estimated cost per coach, against
 * the $100 monthly budget. Shape of public.admin_assistant_usage() (20261231300000_assistant_coach_day.sql).
 * Money is whole micro-dollars ($1 = 1,000,000), as in the database.
 */
export type SovaUsageCoach = {
  coach_id: string;
  name: string | null;
  workspace_name: string | null;
  is_test: boolean;
  sova_on: boolean;
  off_since: string | null;
  today: number;
  month_uses: number;
  month_micro_usd: number;
};

export type SovaUsage = {
  month: string;
  spent_micro_usd: number;
  stopped: boolean;
  stopped_at: string | null;
  resets_at: string;
  today_uses: number;
  limits: { coach_day: number; global_day: number; budget_micro_usd: number; call_micro_usd: number };
  coaches: SovaUsageCoach[];
};

/** The page's warning line: from $80 (drawing pick c), shown on the page only. */
export const NEAR_BUDGET_MICRO_USD = 80_000_000;

/** The database answer, or null when it isn't one (the page then shows "Couldn't load"). */
export function readUsage(value: unknown): SovaUsage | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<SovaUsage>;
  if (!Array.isArray(v.coaches) || typeof v.spent_micro_usd !== 'number' || !v.limits || typeof v.resets_at !== 'string') return null;
  return v as SovaUsage;
}

export const usd = (micro: number): string => `$${(Math.max(micro, 0) / 1_000_000).toFixed(2)}`;

/** Average cost of one use this month, to a tenth of a cent. */
export const perUseLabel = (micro: number, uses: number): string => (uses > 0 ? `$${(micro / uses / 1_000_000).toFixed(3)}` : '—');

export type BudgetTone = 'ok' | 'near' | 'reached';

export function budgetState(u: Pick<SovaUsage, 'spent_micro_usd' | 'stopped' | 'limits'>): { tone: BudgetTone; percent: number; leftMicro: number } {
  const budget = u.limits.budget_micro_usd;
  const tone: BudgetTone = u.stopped ? 'reached' : u.spent_micro_usd >= NEAR_BUDGET_MICRO_USD ? 'near' : 'ok';
  return { tone, percent: Math.min(100, Math.round((u.spent_micro_usd / budget) * 100)), leftMicro: Math.max(budget - u.spent_micro_usd, 0) };
}

export type SovaUsageTable = {
  rows: SovaUsageCoach[];
  /** Test accounts left out of the list ("Show test accounts" off), still in every total. Null when none are hidden. */
  hiddenTest: { uses: number; micro: number } | null;
  /** Cost of coaches deleted this month: the month total minus every listed coach. Their uses went with them. */
  removedMicro: number;
  total: { today: number; uses: number; micro: number };
  /** Nobody used Sova this month. */
  empty: boolean;
  /** Who has Sova on, for the empty state. */
  onNames: string[];
};

export function sovaUsageTable(u: SovaUsage, showTest: boolean): SovaUsageTable {
  const all = [...u.coaches].sort((a, b) => b.month_micro_usd - a.month_micro_usd || b.today - a.today || (a.name ?? '').localeCompare(b.name ?? ''));
  const hidden = showTest ? [] : all.filter((c) => c.is_test);
  const sum = (list: SovaUsageCoach[], key: 'month_uses' | 'month_micro_usd') => list.reduce((n, c) => n + c[key], 0);
  const uses = sum(all, 'month_uses');
  return {
    rows: showTest ? all : all.filter((c) => !c.is_test),
    hiddenTest: hidden.length > 0 ? { uses: sum(hidden, 'month_uses'), micro: sum(hidden, 'month_micro_usd') } : null,
    removedMicro: Math.max(u.spent_micro_usd - sum(all, 'month_micro_usd'), 0),
    total: { today: u.today_uses, uses, micro: u.spent_micro_usd },
    empty: uses === 0 && u.spent_micro_usd === 0 && u.today_uses === 0,
    onNames: all.filter((c) => c.sova_on).map((c) => c.name?.trim() || 'a coach'),
  };
}

/** Under each Sova switch on the Coaches page. */
export function coachTodayLabel(today: number, limit: number): { text: string; atLimit: boolean } {
  return { text: `${today} ${today === 1 ? 'use' : 'uses'} today`, atLimit: today >= limit };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Mon 18 Jan 2027", the UTC day (the page's window is the UTC month). */
export const utcDayLabel = (d: Date): string => `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/** "JANUARY (UTC)" comes from this too: the month's name. */
export const utcMonthName = (month: string): string =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(`${month}T00:00:00Z`));

/** "1 Feb, 00:00 UTC". */
export function utcResetLabel(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
}

/** "10:42 UTC". */
export const utcTimeLabel = (iso: string): string => {
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
};

export const offSinceLabel = (iso: string | null): string => {
  if (!iso) return 'Sova off';
  const d = new Date(iso);
  return `Sova off since ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
