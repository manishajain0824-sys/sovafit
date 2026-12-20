// The Metrics screen's plumbing that needs no phone: the saved copies, the database rows read as types, and the Apple
// Health import batches. Pure, so it is unit tested. The numbers on the cards come from metricSummary in @caltracker/shared.
import { type DeviceMetricSource, isCustomMetricKind, isMetricInRange, isMetricKey, metricAllowsSource, toClientMetricPrefs, toMetricEntry, toMetricGroupId, toMetricTileEntries } from '@caltracker/shared';
import type { ClientMetricPrefs, CustomMetricRecord, IsoDate, MetricEntry, MetricEntryRow, MetricKey, MetricLayout, MetricTileKey } from '@caltracker/shared';

/** Everything the client's Metrics screen shows: their values, the custom metrics they can see, and their tile layout. */
export type MetricsBundle = {
  entries: MetricEntry<MetricTileKey>[];
  /** Every all-client custom metric and the client's own one-client ones (archived too, as RLS returns them). */
  customs: CustomMetricRecord[];
  /** my_metric_layout: the client's own layout, else the coach's default, else null. */
  layout: MetricLayout | null;
  /** client_metric_prefs: the client's order and hidden rows, and what the coach requires; null when none saved. */
  prefs: ClientMetricPrefs | null;
};

/** The first saved copy (built-in metrics only). Kept as it is: older builds still write and read it. */
export function serializeMetrics(entries: readonly MetricEntry[]): string {
  return JSON.stringify({ v: 1, entries });
}

/** A saved entry (as JSON.stringify wrote a MetricEntry) as the view row it came from, so the same checks read it. */
function cachedEntryRow(e: unknown): MetricEntryRow | null {
  if (typeof e !== 'object' || e === null) return null;
  const x = e as Record<string, unknown>;
  const str = (k: string) => (typeof x[k] === 'string' ? x[k] : null);
  return {
    origin: str('origin'),
    id: str('id'),
    metric_key: str('metricKey'),
    value: typeof x.value === 'number' ? x.value : null,
    measured_on: str('measuredOn'),
    measured_at: str('measuredAt'),
    created_at: str('createdAt'),
    source: str('source'),
    entered_by_role: str('enteredBy'),
    external_id: str('externalId'),
  };
}

/** The saved JSON at version `v`, or null when missing, unreadable or another version. */
function savedCopy(raw: string | null, v: number): Record<string, unknown> | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || (parsed as { v?: unknown }).v !== v) return null;
  return parsed as Record<string, unknown>;
}

/** The saved copy, or null when missing or not something this version wrote. Entries it cannot read are left out. */
export function parseCachedMetrics(raw: string | null): MetricEntry[] | null {
  const entries = savedCopy(raw, 1)?.entries;
  if (!Array.isArray(entries)) return null;
  return entries.flatMap((e: unknown) => {
    const row = cachedEntryRow(e);
    const parsed = row ? toMetricEntry(row) : null;
    return parsed ? [parsed] : [];
  });
}

export function serializeMetricsBundle(b: MetricsBundle): string {
  return JSON.stringify({ v: 2, entries: b.entries, customs: b.customs, layout: b.layout, prefs: b.prefs });
}

/**
 * The saved bundle, or null when missing or not something this version wrote. Entries and custom metrics it cannot
 * read are left out; a layout it cannot read is null (the standard tiles).
 */
export function parseCachedMetricsBundle(raw: string | null): MetricsBundle | null {
  const copy = savedCopy(raw, 2);
  if (!copy || !Array.isArray(copy.entries) || !Array.isArray(copy.customs)) return null;
  const rows = copy.entries.flatMap((e: unknown) => {
    const row = cachedEntryRow(e);
    return row ? [row] : [];
  });
  return {
    entries: toMetricTileEntries(rows),
    customs: copy.customs.flatMap((c: unknown) => {
      const r = toCustomMetricRecord(c);
      return r ? [r] : [];
    }),
    layout: toMetricLayout(copy.layout),
    // Copies saved before 5 Dec have none: nothing required, the usual order.
    prefs: toClientMetricPrefs(copy.prefs),
  };
}

/**
 * A custom_metrics row (or its saved copy) as a CustomMetricRecord, or null when it lacks an id, name or range. An
 * unknown kind reads as a number (shown as stored); anything but 'client' as made by the coach.
 */
export function toCustomMetricRecord(row: unknown): CustomMetricRecord | null {
  if (typeof row !== 'object' || row === null) return null;
  const x = row as Record<string, unknown>;
  const min = Number(x.min);
  const max = Number(x.max);
  const decimals = Number(x.decimals);
  if (typeof x.id !== 'string' || typeof x.name !== 'string' || x.min == null || x.max == null || !Number.isFinite(min) || !Number.isFinite(max)) {
    return null;
  }
  return {
    id: x.id,
    name: x.name,
    kind: isCustomMetricKind(x.kind) ? x.kind : 'number',
    unit_label: typeof x.unit_label === 'string' ? x.unit_label : '',
    min,
    max,
    decimals: Number.isInteger(decimals) && decimals >= 0 && decimals <= 2 ? decimals : 1,
    archived_at: typeof x.archived_at === 'string' ? x.archived_at : null,
    client_id: typeof x.client_id === 'string' ? x.client_id : null,
    created_by_role: x.created_by_role === 'client' ? 'client' : 'coach',
    metric_group: toMetricGroupId(x.metric_group),
  };
}

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');

/** my_metric_layout's answer ({ order, hidden }) as a MetricLayout, or null (none saved, or not readable). */
export function toMetricLayout(json: unknown): MetricLayout | null {
  if (typeof json !== 'object' || json === null) return null;
  const { order, hidden } = json as { order?: unknown; hidden?: unknown };
  return isStringArray(order) && isStringArray(hidden) ? { order, hidden } : null;
}

/** One Apple Health sample, already in stored units (kg, %, mL/kg/min, cm, bpm). */
export interface AppleHealthSample {
  /** HealthKit's sample UUID. */
  externalId: string;
  metricKey: MetricKey;
  value: number;
  /** The client's local date of the sample. */
  measuredOn: IsoDate;
  /** ISO time of the sample. */
  measuredAt: string | null;
}

export const APPLE_HEALTH_BATCH = 500;
/** Apple Health ids per delete request (they go in the request address). */
export const DELETE_CHUNK = 100;

/** `items` in groups of at most `size`. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A calendar date that exists (not 2026-02-30). */
function isRealDate(d: string): boolean {
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

/** Today's UTC date plus one day (the latest date the database takes), as YYYY-MM-DD. */
function latestDate(now: Date): string {
  return new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
}

/** The UTC date of an ISO time, as the database reads it ("2026-11-19T01:00:00+05:00" is 2026-11-18), or "" if unreadable. */
function utcDate(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10);
}

/**
 * The samples the database will take, in batches of at most 500 for sync_apple_health_metrics / sync_health_metrics: a
 * known metric that `source` (Apple Health by default, or Health Connect) can bring, inside its range, with an id, dated from 2000-01-01 to tomorrow (UTC), and a time no more
 * than a day ahead and within a day of its date (as the database checks). The same id twice keeps the later one.
 * Anything else is skipped, so one odd reading never stops a whole batch.
 */
export function appleHealthBatches(
  samples: readonly AppleHealthSample[],
  now = new Date(),
  size = APPLE_HEALTH_BATCH,
  source: DeviceMetricSource = 'apple_health',
) {
  const maxDate = latestDate(now);
  const maxTime = now.getTime() + 86_400_000;
  const byId = new Map<string, AppleHealthSample>();
  for (const s of samples) {
    if (
      !isMetricKey(s.metricKey) ||
      !metricAllowsSource(s.metricKey, source) ||
      !isMetricInRange(s.metricKey, s.value) ||
      s.externalId.length === 0 ||
      s.externalId.length > 200 ||
      !DATE.test(s.measuredOn) ||
      !isRealDate(s.measuredOn) ||
      s.measuredOn < '2000-01-01' ||
      s.measuredOn > maxDate ||
      (s.measuredAt !== null &&
        !(Date.parse(s.measuredAt) <= maxTime &&
          Math.abs(Date.parse(utcDate(s.measuredAt)) - Date.parse(s.measuredOn)) <= 86_400_000))
    ) {
      continue;
    }
    byId.delete(s.externalId); // keep the later copy, in its later position
    byId.set(s.externalId, s);
  }
  const rows = [...byId.values()].map((s) => ({
    external_id: s.externalId,
    metric_key: s.metricKey,
    value: s.value,
    measured_on: s.measuredOn,
    measured_at: s.measuredAt,
  }));
  return chunk(rows, size);
}

export const SIGNED_OUT_MIDWAY = 'Signed out while sending Apple Health readings.';

/**
 * Sends `batches` one after another, asking `stillOk` before each (so a different account signed in halfway gets none
 * of the rest). Throws SIGNED_OUT_MIDWAY when it says no. Returns the sum of what `send` returned.
 */
export async function sendBatches<T>(batches: readonly T[], stillOk: () => Promise<boolean>, send: (batch: T) => Promise<number>): Promise<number> {
  let total = 0;
  for (const batch of batches) {
    if (!(await stillOk())) throw new Error(SIGNED_OUT_MIDWAY);
    total += await send(batch);
  }
  return total;
}
