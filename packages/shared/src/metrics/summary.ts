import { CHART_RANGES, CHART_RANGE_LABELS } from '../body/series';
import type { ChartRange, SeriesPoint } from '../body/series';
import { addDays } from '../dates/dates';
import type { IsoDate } from '../dates/dates';
import { METRIC_KEYS, isDailyTotalKey, isMetricKey, isMetricSource, isMetricTileKey } from './catalogue';
import type { MetricEnteredBy, MetricKey, MetricSource, MetricTileKey } from './catalogue';

/** The Metrics cards' ranges: 3 months, 1 year, all (the same ranges as the body charts). */
export const METRIC_RANGES = CHART_RANGES;
export type MetricRange = ChartRange;
export const METRIC_RANGE_LABELS = CHART_RANGE_LABELS;
const RANGE_DAYS: Record<MetricRange, number | null> = { '3m': 91, '1y': 365, all: null };

/** Which table a value lives in: new Metrics entries, or an InBody scan / weigh-in in the older body tables. */
export type MetricOrigin = 'body_metrics' | 'body_measurements';

/**
 * One value, as read from the metric_entries view. Stored units (kg, %, mL/kg/min, cm, bpm). `K` is the kind of key:
 * the six built-in metrics (the default, what toMetricEntries reads), or MetricTileKey with the coach's own metrics too.
 */
export interface MetricEntry<K extends string = MetricKey> {
  origin: MetricOrigin;
  /** The body_metrics row, or the body_measurements row (a scan holds several values under one id). */
  id: string;
  metricKey: K;
  value: number;
  measuredOn: IsoDate;
  /** Exact time when known (Apple Health), else null. */
  measuredAt: string | null;
  createdAt: string;
  source: MetricSource;
  enteredBy: MetricEnteredBy;
  /** Apple Health sample id, else null. */
  externalId: string | null;
}

/** A metric_entries row as the database returns it (every column may be null in a view). */
export interface MetricEntryRow {
  origin: string | null;
  id: string | null;
  metric_key: string | null;
  value: number | string | null;
  measured_on: string | null;
  measured_at: string | null;
  created_at: string | null;
  source: string | null;
  entered_by_role: string | null;
  external_id: string | null;
}

/**
 * A view row as a MetricEntry, or null when the row is incomplete or uses a metric or source this version does not
 * know (so a newer database never breaks an older app; the row is simply left out).
 */
export function toMetricEntry(row: MetricEntryRow): MetricEntry | null {
  return readEntry(row, isMetricKey);
}

function readEntry<K extends string>(row: MetricEntryRow, isKey: (v: unknown) => v is K): MetricEntry<K> | null {
  const value = row.value === null ? NaN : Number(row.value);
  if (
    (row.origin !== 'body_metrics' && row.origin !== 'body_measurements') ||
    !row.id ||
    !isKey(row.metric_key) ||
    !Number.isFinite(value) ||
    !row.measured_on ||
    !isMetricSource(row.source) ||
    (row.entered_by_role !== 'coach' && row.entered_by_role !== 'client')
  ) {
    return null;
  }
  return {
    origin: row.origin,
    id: row.id,
    metricKey: row.metric_key,
    value,
    measuredOn: row.measured_on,
    measuredAt: row.measured_at,
    createdAt: row.created_at ?? '',
    source: row.source,
    enteredBy: row.entered_by_role,
    externalId: row.external_id,
  };
}

/** Rows to MetricEntry, dropping any that toMetricEntry cannot read. */
export function toMetricEntries(rows: readonly MetricEntryRow[]): MetricEntry[] {
  return rows.flatMap((r) => {
    const e = toMetricEntry(r);
    return e ? [e] : [];
  });
}

/** Like toMetricEntries, but keeps the coach's own metrics (custom:<uuid>) too. Opt-in, for screens that show them. */
export function toMetricTileEntries(rows: readonly MetricEntryRow[]): MetricEntry<MetricTileKey>[] {
  return rows.flatMap((r) => {
    const e = readEntry(r, isMetricTileKey);
    return e ? [e] : [];
  });
}

/**
 * When one day has several values for a metric, which one the card shows. A value someone entered (by hand or from
 * an InBody scan) beats an Apple Health or Health Connect import of the same day; within the same rank the later one wins (measured
 * time, else when it was saved). Steps and sleep given by both imports are the exception: see beatsForDay.
 */
const SOURCE_RANK: Record<MetricSource, number> = { apple_health: 0, health_connect: 0, inbody_scan: 1, manual: 1 };

function beats(a: MetricEntry<string>, b: MetricEntry<string>): boolean {
  const ra = SOURCE_RANK[a.source];
  const rb = SOURCE_RANK[b.source];
  if (ra !== rb) return ra > rb;
  const ta = a.measuredAt ?? a.createdAt;
  const tb = b.measuredAt ?? b.createdAt;
  return ta >= tb;
}

/**
 * Steps and sleep are totals for a day, so when the iPhone and an Android phone both give one day the higher total is
 * the fuller one and wins. Only between those two: a typed value still beats both.
 */
function beatsForDay(a: MetricEntry<string>, b: MetricEntry<string>): boolean {
  const twoImports = SOURCE_RANK[a.source] === 0 && SOURCE_RANK[b.source] === 0 && a.source !== b.source;
  if (twoImports && isDailyTotalKey(a.metricKey) && a.value !== b.value) return a.value > b.value;
  return beats(a, b);
}

/** One entry per day for one metric (the one the day shows), oldest first. Entries may come in any order. */
export function metricDailyEntries<K extends string>(entries: readonly MetricEntry<K>[], key: K): MetricEntry<K>[] {
  // First the latest from each source (a corrected total replaces the earlier one), then the day picks among sources.
  const bySource = new Map<string, MetricEntry<K>>();
  for (const e of entries) {
    if (e.metricKey !== key) continue;
    const slot = `${e.measuredOn} ${e.source}`;
    const have = bySource.get(slot);
    if (!have || beats(e, have)) bySource.set(slot, e);
  }
  const byDate = new Map<IsoDate, MetricEntry<K>>();
  for (const e of bySource.values()) {
    const have = byDate.get(e.measuredOn);
    if (!have || beatsForDay(e, have)) byDate.set(e.measuredOn, e);
  }
  return [...byDate.values()].sort((a, b) => (a.measuredOn < b.measuredOn ? -1 : a.measuredOn > b.measuredOn ? 1 : 0));
}

/**
 * The readings a chart averages. A daily total (steps, sleep) is one value per day, the one the day shows, so two
 * phones' totals are never averaged; any other metric keeps every reading.
 */
export function metricChartEntries<K extends string>(entries: readonly MetricEntry<K>[], key: K): MetricEntry<K>[] {
  return isDailyTotalKey(key) ? metricDailyEntries(entries, key) : entries.filter((e) => e.metricKey === key);
}

export interface MetricSummary<K extends string = MetricKey> {
  key: K;
  /** The latest value of all time (not only the range), or null if never measured. */
  latest: MetricEntry<K> | null;
  /**
   * Latest minus the first value in the range, in stored units; null with fewer than 2 days in the range. For a daily
   * total (steps, sleep) today's partial value is left out: the change runs to the last complete day.
   */
  change: number | null;
  /** The day the change is measured from (the first value in the range), or null. */
  changeFrom: IsoDate | null;
  /** True when the latest value is today's running total of a daily-total metric (shown as "so far today"). */
  partialToday: boolean;
  /** One point per day in the range, oldest first, for the trend line. */
  points: SeriesPoint[];
}

/** The dates a Metrics range covers, or null for all time (the chart's x-axis spans this window). */
export function metricRangeWindow(range: MetricRange, today: IsoDate): { from: IsoDate; to: IsoDate } | null {
  const days = RANGE_DAYS[range];
  return days === null ? null : { from: addDays(today, -days), to: today };
}

/** One Metrics card: latest value, change over the range, and its points. */
export function metricSummary<K extends string>(entries: readonly MetricEntry<K>[], key: K, range: MetricRange, today: IsoDate): MetricSummary<K> {
  const days = RANGE_DAYS[range];
  const from = days === null ? null : addDays(today, -days);
  const daily = metricDailyEntries(entries, key);
  const inRange = from === null ? daily : daily.filter((e) => e.measuredOn >= from);
  const partialToday = isDailyTotalKey(key) && daily.at(-1)?.measuredOn === today;
  const complete = partialToday ? inRange.filter((e) => e.measuredOn !== today) : inRange;
  const first = complete[0];
  const last = complete.at(-1);
  const hasChange = first !== undefined && last !== undefined && complete.length >= 2;
  return {
    key,
    latest: daily.at(-1) ?? null,
    change: hasChange ? Math.round((last.value - first.value) * 1000) / 1000 : null,
    changeFrom: hasChange ? first.measuredOn : null,
    partialToday,
    points: inRange.map((e) => ({ date: e.measuredOn, value: e.value })),
  };
}

/** Every card, in catalogue order. */
export function metricsSummary(entries: readonly MetricEntry[], range: MetricRange, today: IsoDate): MetricSummary[] {
  return METRIC_KEYS.map((key) => metricSummary(entries, key, range, today));
}

/**
 * Who may change an entry from the Metrics screens. The database decides in the end (RLS); this only hides buttons
 * that would be refused. The coach: any manual entry (theirs or the client's). The client: their own manual entries.
 * Scan values and old weigh-ins (origin body_measurements) are changed where they were made (the scan form, the
 * weigh-in), so they are not editable here. Apple Health imports are changed in Apple Health.
 */
export function canEditMetricEntry(entry: MetricEntry<string>, viewer: MetricEnteredBy): boolean {
  if (entry.origin !== 'body_metrics' || entry.source !== 'manual') return false;
  return viewer === 'coach' || entry.enteredBy === 'client';
}

/**
 * Who may delete an entry from the Metrics screens (RLS decides in the end). The coach: any Metrics entry, Apple Health
 * imports too. The client: the entries they entered (typed in or imported from Apple Health). Scan values and old
 * weigh-ins are deleted where they were made.
 */
export function canDeleteMetricEntry(entry: MetricEntry<string>, viewer: MetricEnteredBy): boolean {
  if (entry.origin !== 'body_metrics') return false;
  return viewer === 'coach' || entry.enteredBy === 'client';
}
