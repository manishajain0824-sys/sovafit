import { diffDays } from '../dates/dates';
import type { IsoDate } from '../dates/dates';
import { compareByLastName, formatFullName } from '../names';
import { smartFilter } from '../search/smart-search';
import type { Units } from '../units/units';
import { displayValue } from './metrics';

/**
 * InBody scans, all clients (coach site, Clients › InBody scans and Assessments › InBody scans): each client's latest
 * coach-entered scan, the change since their scan before, how many scans they have, and who hasn't had one in a while.
 */

/** "No scan in 60+ days": the latest scan is this many days old or more (a client never scanned isn't counted). */
export const INBODY_STALE_DAYS = 60;

/** The measures the list shows, in column order. */
export const ROSTER_METRICS = ['weight_kg', 'body_fat_pct', 'smm_kg', 'visceral_fat'] as const;
export type RosterMetric = (typeof ROSTER_METRICS)[number];

export type RosterClient = { id: string; firstName: string; lastName: string };
export type RosterScan = { clientId: string; measuredOn: IsoDate; createdAt: string; values: Record<string, number> };
export type RosterRow = {
  clientId: string;
  name: string;
  firstName: string;
  lastName: string;
  latestOn: IsoDate | null;
  /** The first scan's date ("since 18 Jul"). */
  firstOn: IsoDate | null;
  scanCount: number;
  /** The latest scan is INBODY_STALE_DAYS or more old. */
  stale: boolean;
  /** The latest scan's values (stored units, kg for mass). */
  latest: Partial<Record<RosterMetric, number>>;
  /** For each measure in the latest scan: its value in the newest earlier scan that has it. */
  previous: Partial<Record<RosterMetric, number>>;
};

/** One row per client (scans of anyone else are ignored); scans in any order, a day scanned twice keeps the one entered last. */
export function inbodyRoster(clients: readonly RosterClient[], scans: readonly RosterScan[], today: IsoDate): RosterRow[] {
  const byClient = new Map<string, RosterScan[]>();
  for (const s of scans) {
    const list = byClient.get(s.clientId);
    if (list) list.push(s);
    else byClient.set(s.clientId, [s]);
  }
  return clients.map((c) => {
    // Newest first: by date, then the one entered last.
    const own = [...(byClient.get(c.id) ?? [])].sort((a, b) => b.measuredOn.localeCompare(a.measuredOn) || b.createdAt.localeCompare(a.createdAt));
    const [last, ...earlier] = own;
    const latest: RosterRow['latest'] = {};
    const previous: RosterRow['previous'] = {};
    if (last) {
      for (const key of ROSTER_METRICS) {
        const v = last.values[key];
        if (v === undefined) continue;
        latest[key] = v;
        const before = earlier.find((s) => s.measuredOn < last.measuredOn && s.values[key] !== undefined);
        if (before) previous[key] = before.values[key]!;
      }
    }
    const latestOn = last?.measuredOn ?? null;
    return {
      clientId: c.id,
      name: formatFullName(c) || 'Client',
      firstName: c.firstName,
      lastName: c.lastName,
      latestOn,
      firstOn: own.at(-1)?.measuredOn ?? null,
      scanCount: own.length,
      stale: latestOn !== null && diffDays(latestOn, today) >= INBODY_STALE_DAYS,
      latest,
      previous,
    };
  });
}

export type ChangeTone = 'good' | 'bad' | 'neutral';
/** Which way is the right way. Weight depends on the client's goal, so it (and every other measure) stays neutral. */
const GOOD_WHEN: Partial<Record<string, 'up' | 'down'>> = { body_fat_pct: 'down', smm_kg: 'up', visceral_fat: 'down' };
/** Measures shown as whole numbers; every other one keeps one decimal (168.0 lb, 12.0%). */
const WHOLE = new Set(['visceral_fat', 'bmr_kcal', 'inbody_score']);
const MASS = new Set<string>(['weight_kg', 'smm_kg', 'bfm_kg', 'lbm_kg', 'tbw_kg', 'seg_lean_ra_kg', 'seg_lean_la_kg', 'seg_lean_trunk_kg', 'seg_lean_rl_kg', 'seg_lean_ll_kg']);

/**
 * A scan value as the InBody screens show it: "137.9", "10.2%", "1583", "6" (mass in the coach's units, always one
 * decimal). With `unit`, mass gets " lb" / " kg".
 */
export function formatScanNumber(key: string, value: number, units: Units, o: { unit?: boolean } = {}): string {
  const v = displayValue(key, value, units);
  if (WHOLE.has(key)) return String(Math.round(v));
  const text = v.toFixed(1);
  if (key === 'body_fat_pct') return `${text}%`;
  return o.unit && MASS.has(key) ? `${text} ${units}` : text;
}

/** "−1.1" (green when it moved the right way), from the two values as they are shown in the coach's units. */
export function rosterChange(key: string, latest: number, previous: number, units: Units): { text: string; tone: ChangeTone } {
  const whole = WHOLE.has(key);
  const diff = Math.round((displayValue(key, latest, units) - displayValue(key, previous, units)) * 10) / 10;
  const size = whole ? String(Math.round(Math.abs(diff))) : Math.abs(diff).toFixed(1);
  if (diff === 0) return { text: `±${size}`, tone: 'neutral' };
  const text = `${diff < 0 ? '−' : '+'}${size}`;
  const good = GOOD_WHEN[key];
  return { text, tone: good === undefined ? 'neutral' : (diff > 0) === (good === 'up') ? 'good' : 'bad' };
}

export const ROSTER_SORTS = ['latest', 'oldest', 'name'] as const;
export type RosterSort = (typeof ROSTER_SORTS)[number];
export const ROSTER_SORT_LABELS: Record<RosterSort, string> = { latest: 'Latest scan', oldest: 'Oldest scan', name: 'Name' };

/** The list as shown: name search (the shared smart search), the "No scan in 60+ days" filter, then the sort. */
export function rosterView(rows: readonly RosterRow[], o: { query: string; staleOnly: boolean; sort: RosterSort }): RosterRow[] {
  const kept = o.staleOnly ? rows.filter((r) => r.stale) : [...rows];
  const sorted = kept.sort((a, b) => {
    if (o.sort !== 'name') {
      // Clients never scanned go last either way.
      if (a.latestOn === null || b.latestOn === null) {
        if (a.latestOn !== b.latestOn) return a.latestOn === null ? 1 : -1;
      } else if (a.latestOn !== b.latestOn) {
        return o.sort === 'latest' ? b.latestOn.localeCompare(a.latestOn) : a.latestOn.localeCompare(b.latestOn);
      }
    }
    return compareByLastName(a, b);
  });
  return smartFilter(sorted, o.query, (r) => r.name);
}
