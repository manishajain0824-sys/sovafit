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
/** Which way is the right way: weight depends on the client's goal, so it stays neutral. */
const GOOD_WHEN: Record<RosterMetric, 'up' | 'down' | null> = { weight_kg: null, body_fat_pct: 'down', smm_kg: 'up', visceral_fat: 'down' };

/** "−1.1" (green when it moved the right way), from the two values as they are shown in the coach's units. */
export function rosterChange(key: RosterMetric, latest: number, previous: number, units: Units): { text: string; tone: ChangeTone } {
  const diff = Math.round((displayValue(key, latest, units) - displayValue(key, previous, units)) * 10) / 10;
  if (diff === 0) return { text: '±0', tone: 'neutral' };
  const text = `${diff < 0 ? '−' : '+'}${Math.abs(diff)}`;
  const good = GOOD_WHEN[key];
  return { text, tone: good === null ? 'neutral' : (diff > 0) === (good === 'up') ? 'good' : 'bad' };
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
