import { addDays, diffDays, type Database, type ErrorCode, type IsoDate } from '@caltracker/shared';

// The redesigned Home's sections and the coach's layout of them (docs/superpowers/specs/
// 2026-12-03-coach-home-redesign-design.md). Saved per coach and workspace in coach_home_prefs; this file turns a
// saved row into a layout that always holds every section exactly once, whatever an older or newer release saved.

export const SECTION_KEYS = ['search', 'quick', 'assess', 'overview', 'upcoming', 'attention', 'activity', 'pinned'] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];

/** Edit Home's list: each section's name and what it holds. */
export const SECTION_INFO: Record<SectionKey, { title: string; sub: string }> = {
  search: { title: 'Search', sub: 'Can be moved, not hidden' },
  quick: { title: 'Quick actions', sub: 'Add client, New workout' },
  assess: { title: 'Run an assessment', sub: 'Start an assessment' },
  overview: { title: 'Client overview', sub: 'Clients, adherence, forms, PRs' },
  upcoming: { title: 'Upcoming workouts', sub: 'Next 7 days of planned workouts' },
  attention: { title: 'Needs attention', sub: 'Missed, assessments, forms' },
  activity: { title: 'Recent activity', sub: 'Latest workouts, PRs, assessments' },
  pinned: { title: 'Pinned forms', sub: 'Forms you fill in during a session' },
};

/** Search can be moved but never hidden or collapsed. */
export const ALWAYS_SHOWN: ReadonlySet<SectionKey> = new Set(['search']);

/**
 * Sections with no collapse control, always drawn open (Search; Quick actions and Run an assessment since 4 Dec 2026,
 * head coach). A layout saved before then may still list Quick actions or Run an assessment as collapsed: that is
 * ignored when read (and dropped on the next save), so neither can be left stuck shut. The saved format is unchanged.
 */
export const NEVER_COLLAPSED: ReadonlySet<SectionKey> = new Set(['search', 'quick', 'assess']);

/** The Client overview's period choice, as the database types it (coach_home_period: '7d' | '30d' | 'custom'). */
export type PeriodKind = Database['public']['Enums']['coach_home_period'];
export type Period = { kind: '7d' } | { kind: '30d' } | { kind: 'custom'; from: IsoDate; to: IsoDate };
// Fails to compile if the database's period choices and the website's drift apart.
const PERIOD_KINDS_MATCH: [PeriodKind] extends [Period['kind']] ? ([Period['kind']] extends [PeriodKind] ? true : never) : never = true;
void PERIOD_KINDS_MATCH;
export type HomeLayout = { order: SectionKey[]; hidden: SectionKey[]; collapsed: SectionKey[]; period: Period };
/** A coach_home_prefs row, as read and as save_coach_home_prefs takes it. */
export type LayoutRow = Pick<
  Database['public']['Tables']['coach_home_prefs']['Row'],
  'section_order' | 'hidden' | 'collapsed' | 'period' | 'period_from' | 'period_to'
>;

export const DEFAULT_LAYOUT: HomeLayout = { order: [...SECTION_KEYS], hidden: [], collapsed: [], period: { kind: '7d' } };

const isKey = (k: string): k is SectionKey => (SECTION_KEYS as readonly string[]).includes(k);
const known = (keys: readonly string[]): SectionKey[] => [...new Set(keys.filter(isKey))];

/** The saved order with unknown keys dropped and each missing section put back after the one before it by default. */
function fullOrder(saved: readonly string[]): SectionKey[] {
  const order = known(saved);
  SECTION_KEYS.forEach((key, i) => {
    if (order.includes(key)) return;
    const before = SECTION_KEYS.slice(0, i).reverse().find((k) => order.includes(k));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, key);
  });
  return order;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function resolveLayout(row: LayoutRow | null): HomeLayout {
  if (!row) return DEFAULT_LAYOUT;
  const period: Period =
    row.period === '30d'
      ? { kind: '30d' }
      : row.period === 'custom' && row.period_from && row.period_to && ISO.test(row.period_from) && ISO.test(row.period_to)
        ? { kind: 'custom', from: row.period_from, to: row.period_to }
        : { kind: '7d' };
  return {
    order: fullOrder(row.section_order),
    hidden: known(row.hidden).filter((k) => !ALWAYS_SHOWN.has(k)),
    collapsed: known(row.collapsed).filter((k) => !NEVER_COLLAPSED.has(k)),
    period,
  };
}

export function layoutRow(l: HomeLayout): LayoutRow {
  return {
    section_order: l.order,
    hidden: l.hidden,
    collapsed: l.collapsed,
    period: l.period.kind,
    period_from: l.period.kind === 'custom' ? l.period.from : null,
    period_to: l.period.kind === 'custom' ? l.period.to : null,
  };
}

/** The order with `key` moved by one place (-1 up, 1 down) or to an index; unchanged at either end. */
export function moveSection(order: readonly SectionKey[], key: SectionKey, by: -1 | 1 | { to: number }): SectionKey[] {
  const from = order.indexOf(key);
  if (from < 0) return [...order];
  const rest = order.filter((k) => k !== key);
  const to = typeof by === 'number' ? from + by : by.to;
  const at = Math.max(0, Math.min(rest.length, to));
  return [...rest.slice(0, at), key, ...rest.slice(at)];
}

/** The list with `key` added when absent or taken out when present. */
export function toggleKey(list: readonly SectionKey[], key: SectionKey): SectionKey[] {
  return list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
}

export function periodRange(p: Period, today: IsoDate): { from: IsoDate; to: IsoDate } {
  if (p.kind === 'custom') return { from: p.from, to: p.to };
  return { from: addDays(today, p.kind === '7d' ? -6 : -29), to: today };
}

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayMonthYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const at = (d: IsoDate) => new Date(`${d}T00:00:00Z`);

export function periodLabel(p: Period): string {
  if (p.kind === '7d') return 'Last 7 days';
  if (p.kind === '30d') return 'Last 30 days';
  const fmt = p.from.slice(0, 4) === p.to.slice(0, 4) ? dayMonth : dayMonthYear;
  return `${fmt.format(at(p.from))} – ${fmt.format(at(p.to))}`;
}

/** Why a custom range can't be used (the database allows at most 366 days), or null. */
export function customRangeError(from: string, to: string): ErrorCode | null {
  if (!ISO.test(from) || !ISO.test(to)) return 'home_period_dates';
  if (to < from) return 'home_period_reversed';
  if (diffDays(from, to) > 365) return 'home_period_too_long';
  return null;
}
