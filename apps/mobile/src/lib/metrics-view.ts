// What the client's Metrics screen and the Progress tile show, from the Metrics entries. Pure, so it is unit tested.
// Numbers and units come from @caltracker/shared (metricSummary, formatMetricValue, metricToDisplay).
import {
  METRIC_CATALOGUE,
  MANUAL_METRIC_KEYS,
  addDays,
  diffDays,
  canDeleteMetricEntry,
  canEditMetricEntry,
  formatMetricCompact,
  formatMetricDelta,
  formatMetricValue,
  formatShortDate,
  groupThousands,
  isDailyTotalKey,
  metricDailyEntries,
  metricDefinition,
  metricRangeWindow,
  metricScopeChip,
  metricSummary,
  metricToDisplay,
  metricUnit,
  type AnyMetricDefinition,
  type CustomMetricKind,
  type CustomMetricRecord,
  type IsoDate,
  type MetricEntry,
  type MetricRange,
  type MetricRef,
  type MetricTileKey,
  type Units,
} from '@caltracker/shared';
import type { SeriesPoint } from '@caltracker/shared';
import type { ChartPoint } from '@/components/charts/line-chart';

/** Where a value came from, in the client's words: "logged by you", "logged by Luca", "InBody scan", "from Apple Health". */
export function metricSourceLabel(entry: MetricEntry<string>, coachFirstName: string | null): string {
  if (entry.source === 'apple_health') return 'from Apple Health';
  if (entry.source === 'health_connect') return 'from Health Connect';
  if (entry.source === 'inbody_scan') return 'InBody scan';
  return entry.enteredBy === 'client' ? 'logged by you' : `logged by ${coachFirstName ?? 'your coach'}`;
}

/**
 * How the client may change an entry here: 'metric' (their own Metrics entry), 'weighin' (a weight they logged before
 * Metrics, kept in the older body table), or null (their coach's, a scan, or Apple Health's). The same for a custom
 * metric's values: only the ones the client typed in.
 */
export function clientEditKind(entry: MetricEntry<string>): 'metric' | 'weighin' | null {
  if (canEditMetricEntry(entry, 'client')) return 'metric';
  if (entry.origin === 'body_measurements' && entry.source === 'manual' && entry.enteredBy === 'client' && entry.metricKey === 'weight_kg') {
    return 'weighin';
  }
  return null;
}

/**
 * Whether the client may delete an entry here: their own Metrics entries (typed in or from Apple Health, custom metrics
 * too) and their weigh-ins from before Metrics. Not the coach's entries or scan values.
 */
export function clientCanDelete(entry: MetricEntry<string>): boolean {
  return canDeleteMetricEntry(entry, 'client') || clientEditKind(entry) === 'weighin';
}

/** The value as the number and unit shown separately ("72.3", "kg"; "18.2", "%"; "12,597", "steps"). */
export function metricParts(metric: MetricRef, stored: number, units: Units): { value: string; unit: string } {
  const def = metricDefinition(metric);
  return { value: groupThousands(metricToDisplay(def, stored, units).toFixed(def.decimals)), unit: metricUnit(def, units) };
}

/** The expanded custom tile's line about who made the metric. */
export const METRIC_OWNER_LINE: Record<'you' | 'coach', string> = { you: 'Your own metric', coach: 'From your coach' };

export interface MetricRow {
  key: MetricTileKey;
  def: AnyMetricDefinition;
  label: string;
  /** "Added by you" on a metric the client made; null otherwise (built-in, or the coach's). */
  chip: string | null;
  /** A custom metric's maker ("Your own metric" / "From your coach"); null for the six built-in ones. */
  owner: 'you' | 'coach' | null;
  /** "72.3", or "" with nothing logged (the row then says "Not logged yet" instead). */
  value: string;
  unit: string;
  /** "12 Nov · InBody scan", or "Not logged yet". */
  meta: string;
  /** "−1.5 kg" over the range, or null. A daily total (steps, sleep) runs to the last complete day, not today's. */
  change: string | null;
  /** The latest value is today's running total of a daily-total metric: the meta says "Today so far". */
  partialToday: boolean;
  /** The trend line's points in the range, oldest first (stored units). */
  points: SeriesPoint[];
  latest: MetricEntry<MetricTileKey> | null;
}

/**
 * One row per metric: the six built-in ones in catalogue order, then `customTiles` (clientCustomTiles: the custom
 * metrics the layout shows) in their order. "Latest" is the newest value at all; change and line follow the range.
 */
export function metricRows(
  entries: readonly MetricEntry<MetricTileKey>[],
  range: MetricRange,
  units: Units,
  today: IsoDate,
  coachFirstName: string | null,
  customTiles: readonly AnyMetricDefinition[] = [],
): MetricRow[] {
  return metricRowsOf([...MANUAL_METRIC_KEYS.map((k) => METRIC_CATALOGUE[k]), ...customTiles], entries, range, units, today, coachFirstName);
}

/**
 * One row per metric in `defs`, in that order: the metrics the client shows, in their own order (shownClientMetrics,
 * from their Customize and the coach's required set).
 */
export function metricRowsOf(
  defs: readonly AnyMetricDefinition[],
  entries: readonly MetricEntry<MetricTileKey>[],
  range: MetricRange,
  units: Units,
  today: IsoDate,
  coachFirstName: string | null,
): MetricRow[] {
  // An Apple Health reading (steps, sleep ...) has a row only once something was imported.
  const shown = defs.filter((def) => def.sources.includes('manual') || metricDailyEntries(entries, def.key).length > 0);
  return shown.map((def) => {
    const key = def.key;
    const latest = metricDailyEntries(entries, key).at(-1) ?? null;
    const summary = metricSummary(entries, key, range, today);
    const parts = latest ? metricParts(def, latest.value, units) : { value: '', unit: metricUnit(def, units) };
    return {
      key,
      def,
      label: def.label,
      chip: metricScopeChip(def, 'client', ''),
      owner: def.custom ? (def.createdBy === 'client' ? 'you' : 'coach') : null,
      ...parts,
      meta: latest
        ? `${summary.partialToday ? 'Today so far' : dayLabel(latest.measuredOn, today)} · ${metricSourceLabel(latest, coachFirstName)}`
        : 'Not logged yet',
      change: summary.change === null ? null : formatMetricDelta(def, summary.change, units),
      partialToday: summary.partialToday,
      points: summary.points,
      latest,
    };
  });
}

/**
 * The log sheet's "What" choices: every row's metric in the screen's order (the six built-in ones, then the custom
 * tiles shown), with its definition for parsing the value.
 */
export function logChoices(rows: readonly MetricRow[]): { key: MetricTileKey; label: string; def: AnyMetricDefinition }[] {
  return rows.filter((r) => r.def.sources.includes('manual')).map((r) => ({ key: r.key, label: r.label, def: r.def }));
}

/** A metric just added whose log sheet should open; `reloadSeen` once the reload after Add has started. */
export type PendingLog = { key: MetricTileKey; reloadSeen: boolean };

/**
 * What to do with a pending log sheet: open it once the metric is on screen (and the Add sheet has gone), note that the
 * reload has started, keep waiting, or drop it when the reload failed or finished without the metric, so the sheet never
 * pops up later out of the blue (say, on a pull to refresh much later).
 */
export function pendingLogStep(
  pending: PendingLog,
  { onScreen, sheetOpen, reloading }: { onScreen: boolean; sheetOpen: boolean; reloading: boolean },
): 'open' | 'wait' | 'reload-seen' | 'drop' {
  if (onScreen) return sheetOpen ? 'wait' : 'open';
  if (reloading) return pending.reloadSeen ? 'wait' : 'reload-seen';
  return pending.reloadSeen ? 'drop' : 'wait';
}

function dayLabel(date: IsoDate, today: IsoDate): string {
  return date === today ? 'Today' : formatShortDate(date, today);
}

/** Every entry of one metric, newest first (several on one day all show, so each can be changed). */
export function metricHistory<K extends string>(entries: readonly MetricEntry<K>[], key: K): MetricEntry<K>[] {
  return entries
    .filter((e) => e.metricKey === key)
    .sort((a, b) =>
      a.measuredOn !== b.measuredOn
        ? a.measuredOn < b.measuredOn ? 1 : -1
        : (b.measuredAt ?? b.createdAt).localeCompare(a.measuredAt ?? a.createdAt),
    );
}

/** Apple Health only (steps, sleep ...): nothing can be typed in, so the row offers no "+ Log" and lists every entry. */
export function metricLoggable(def: Pick<AnyMetricDefinition, 'sources'>): boolean {
  return def.sources.includes('manual');
}

/** A row's entries other than the latest one (which the row itself shows), newest first. */
export function earlierEntries<K extends string>(entries: readonly MetricEntry<K>[], key: K, latest: MetricEntry<string> | null): MetricEntry<K>[] {
  return metricHistory(entries, key).filter((e) => !latest || e.origin !== latest.origin || e.id !== latest.id || e.metricKey !== latest.metricKey);
}

/** The log sheet's hint: "Last: 70.5 kg on 12 Nov (InBody scan)", or null with nothing logged. */
export function lastValueLine(
  entries: readonly MetricEntry<string>[],
  metric: MetricRef,
  units: Units,
  today: IsoDate,
  coachFirstName: string | null,
): string | null {
  const def = metricDefinition(metric);
  const last = metricDailyEntries(entries, def.key).at(-1);
  if (!last) return null;
  return `Last: ${formatMetricValue(def, last.value, units)} on ${formatShortDate(last.measuredOn, today)} (${metricSourceLabel(last, coachFirstName)})`;
}

/** The Progress tab's Metrics row: the latest weight, then "Weight · −2.1 kg in 3 months · from Apple Health". */
export function metricsTile(entries: readonly MetricEntry[], units: Units, today: IsoDate): { value: string; sub: string } {
  const latest = metricDailyEntries(entries, 'weight_kg').at(-1);
  if (!latest) return { value: 'Log a metric', sub: 'No weigh-ins yet' };
  const { change } = metricSummary(entries, 'weight_kg', '3m', today);
  return {
    value: formatMetricValue('weight_kg', latest.value, units),
    sub: ['Weight', change === null ? 'latest weigh-in' : `${formatMetricDelta('weight_kg', change, units)} in 3 months`, latest.source === 'apple_health' ? 'from Apple Health' : latest.source === 'health_connect' ? 'from Health Connect' : null]
      .filter(Boolean)
      .join(' · '),
  };
}

/** The sparkline's points scaled into a w×h box (with `pad` around), as "x,y x,y". Empty below 2 points. */
export function sparklinePoints(points: readonly SeriesPoint[], w: number, h: number, pad = 2): string {
  if (points.length < 2) return '';
  const values = points.map((p) => p.value);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  return points
    .map((p, i) => {
      const x = pad + (i * (w - 2 * pad)) / (points.length - 1);
      const y = hi === lo ? h / 2 : pad + ((hi - p.value) * (h - 2 * pad)) / span;
      return `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`;
    })
    .join(' ');
}

/** The Add a metric sheet's line under "Measured as": the unit a value shows in for this client. */
export function addMetricHint(kind: CustomMetricKind, units: Units): string {
  if (kind === 'length') return `Shown in your units: ${units === 'lb' ? 'inches' : 'centimetres'}.`;
  if (kind === 'weight') return `Shown in your units: ${units === 'lb' ? 'pounds' : 'kilograms'}.`;
  if (kind === 'percent') return 'Shown as a percent.';
  return 'A plain number, with a unit if you like.';
}

export const METRIC_NAME_TAKEN = 'You already have a metric with that name.';
export const METRIC_NAME_TAKEN_BY_COACH = 'Your coach already tracks a metric with that name. Try a different name.';

/**
 * The words for a name clash on Add a metric or Rename… (the database refuses it with 23505 but does not say whose
 * metric it clashes with). It is the client's own when one of their live metrics has that name (any case); otherwise it
 * is the coach's: one for every client or for this client alone, shown or hidden from the client's Metrics screen.
 */
export function metricNameTakenText(
  name: string,
  customs: readonly Pick<CustomMetricRecord, 'id' | 'name' | 'archived_at' | 'created_by_role'>[],
  renamingId?: string,
): string {
  const wanted = name.trim().toLowerCase();
  const own = customs.some(
    (c) => c.id !== renamingId && c.archived_at === null && c.created_by_role === 'client' && c.name.trim().toLowerCase() === wanted,
  );
  return own ? METRIC_NAME_TAKEN : METRIC_NAME_TAKEN_BY_COACH;
}

/**
 * The confirm before a client deletes a metric they made (delete_my_metric): the metric and every entry of it go, for
 * their coach too. Undo is offered for a few seconds after.
 */
export function deleteOwnMetricText(label: string, entryCount: number): { title: string; message: string } {
  const what = entryCount === 0 ? 'This deletes the metric.' : `This deletes the metric and its ${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}.`;
  return { title: `Delete ${label}?`, message: `${what} Your coach won’t see ${entryCount === 0 ? 'it' : 'them'} any more.` };
}

/** "Required by Luis" on a metric the coach requires ("Required by your coach" without a name). */
export function requiredByText(coachFirstName: string | null): string {
  return `Required by ${coachFirstName?.trim() || 'your coach'}`;
}

const EPOCH = '2000-01-01';

/**
 * The full chart in an opened Metrics row (owner, 6 Dec): the row's points over the chosen range, an x-axis that
 * spans the whole window (All: first value to today) and texts in the client's units. Null under 2 points.
 */
export function metricChart(row: Pick<MetricRow, 'def' | 'label' | 'points'>, range: MetricRange, units: Units, today: IsoDate) {
  if (row.points.length < 2) return null;
  // Oldest first, whatever order the row keeps, so the chart starts on the newest value.
  const partial = isDailyTotalKey(row.def.key);
  const points = [...row.points].sort((a, b) => a.date.localeCompare(b.date)).map<ChartPoint>((p) => ({
    x: diffDays(EPOCH, p.date),
    y: p.value,
    label: `${formatShortDate(p.date, today)}${partial && p.date === today ? ' (so far)' : ''}: ${formatMetricValue(row.def, p.value, units)}`,
  }));
  const window = metricRangeWindow(range, today);
  const xDomain: [number, number] = window ? [diffDays(EPOCH, window.from), diffDays(EPOCH, window.to)] : [points[0].x, diffDays(EPOCH, today)];
  return {
    points,
    xDomain,
    summary: `${row.label} over time: ${points.length} values`,
    yLabel: (y: number) => formatMetricValue(row.def, y, units),
    /** The y-axis: short ("12.6k steps"), so it fits beside the plot. */
    yTick: (y: number) => formatMetricCompact(row.def, y, units),
    /** Steps: one bar per day (a daily total reads as bars, like Apple Health); the rest a line. */
    variant: row.def.key === 'steps_count' ? ('bars' as const) : ('line' as const),
    xLabel: (x: number) => formatShortDate(addDays(EPOCH, x), today),
  };
}
