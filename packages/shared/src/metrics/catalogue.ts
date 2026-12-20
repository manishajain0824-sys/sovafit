import { typedNumberText } from '../calculators/input';
import { KG_PER_LB, groupThousands } from '../units/units';
import type { Units } from '../units/units';
import type { ErrorCode } from '../analytics/error-codes';

/**
 * The Metrics tab (coach web) and Metrics screen (client app): a fixed list of six body metrics. Values are stored in
 * canonical metric units (kg, %, mL/kg/min, cm, bpm) and shown in each viewer's units: kg or lb for weight and muscle
 * mass, and cm or in for waist (kg → cm, lb → in, the same way distance follows the viewer's weight unit).
 *
 * Keys, ranges and allowed sources mirror the body_metrics table (migration 20261119000100_body_metrics.sql).
 */

export const MANUAL_METRIC_KEYS = ['weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm'] as const;
/**
 * Readings that only a health app brings (Apple Health or Health Connect; daily values, one row per metric per day): they can't be typed in, scanned or
 * required by a coach. Lean body mass here is the health app's estimate, NOT InBody skeletal muscle mass.
 */
export const APPLE_HEALTH_ONLY_KEYS = ['steps_count', 'sleep_hours', 'resp_rate_bpm', 'lean_mass_kg', 'hrv_ms'] as const;
export const METRIC_KEYS = [...MANUAL_METRIC_KEYS, ...APPLE_HEALTH_ONLY_KEYS] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];
export type AppleHealthOnlyKey = (typeof APPLE_HEALTH_ONLY_KEYS)[number];

export function isAppleHealthOnlyKey(v: unknown): v is AppleHealthOnlyKey {
  return typeof v === 'string' && (APPLE_HEALTH_ONLY_KEYS as readonly string[]).includes(v);
}

/**
 * Readings that are a day's running total (steps, sleep): today's value is partial until the day is over, so it is
 * never compared with a full day (owner, 8 Dec: "-6990 steps" at 3 pm).
 */
export const DAILY_TOTAL_KEYS = ['steps_count', 'sleep_hours'] as const;

export function isDailyTotalKey(v: unknown): boolean {
  return typeof v === 'string' && (DAILY_TOTAL_KEYS as readonly string[]).includes(v);
}

/** Where a value came from: typed in by hand, an InBody scan, or the client's Apple Health (iPhone) or Health Connect (Android). */
export const METRIC_SOURCES = ['manual', 'inbody_scan', 'apple_health', 'health_connect'] as const;
export type MetricSource = (typeof METRIC_SOURCES)[number];
export const METRIC_SOURCE_LABELS: Record<MetricSource, string> = {
  manual: 'Logged',
  inbody_scan: 'InBody scan',
  apple_health: 'Apple Health',
  health_connect: 'Health Connect',
};

/** The sources imported from a phone's health app (read only, never typed in). */
export const DEVICE_METRIC_SOURCES = ['apple_health', 'health_connect'] as const;
export type DeviceMetricSource = (typeof DEVICE_METRIC_SOURCES)[number];

export function isDeviceMetricSource(v: unknown): v is DeviceMetricSource {
  return typeof v === 'string' && (DEVICE_METRIC_SOURCES as readonly string[]).includes(v);
}

/** Who entered a value. */
export const METRIC_ENTERED_BY = ['coach', 'client'] as const;
export type MetricEnteredBy = (typeof METRIC_ENTERED_BY)[number];

/** How a metric converts for display. 'plain' (a coach's own metric): shown as stored, in its own unit label. */
export type MetricKind = 'mass' | 'length' | 'percent' | 'vo2' | 'heart_rate' | 'count' | 'hours' | 'rate' | 'hrv';
export type AnyMetricKind = MetricKind | 'plain';

export interface MetricDefinition {
  key: MetricKey;
  label: string;
  /** Longer name where there is room (e.g. "Skeletal muscle mass"). */
  longLabel: string;
  kind: MetricKind;
  /** The stored unit. */
  canonicalUnit: 'kg' | '%' | 'mL/kg/min' | 'cm' | 'bpm' | 'steps' | 'h' | 'br/min' | 'ms';
  /** Decimals shown (in the viewer's unit). */
  decimals: number;
  /** Inclusive stored range. */
  min: number;
  max: number;
  /** Sources a value of this metric can have. */
  sources: readonly MetricSource[];
}

export const METRIC_CATALOGUE: Record<MetricKey, MetricDefinition> = {
  weight_kg: {
    key: 'weight_kg', label: 'Weight', longLabel: 'Weight', kind: 'mass', canonicalUnit: 'kg', decimals: 1,
    min: 20, max: 400, sources: ['manual', 'inbody_scan', 'apple_health', 'health_connect'],
  },
  body_fat_pct: {
    key: 'body_fat_pct', label: 'Body fat', longLabel: 'Body fat', kind: 'percent', canonicalUnit: '%', decimals: 1,
    min: 2, max: 75, sources: ['manual', 'inbody_scan', 'apple_health', 'health_connect'],
  },
  smm_kg: {
    key: 'smm_kg', label: 'Muscle mass', longLabel: 'Skeletal muscle mass', kind: 'mass', canonicalUnit: 'kg',
    decimals: 1, min: 5, max: 120, sources: ['manual', 'inbody_scan'],
  },
  vo2_max: {
    key: 'vo2_max', label: 'VO2 max', longLabel: 'VO2 max', kind: 'vo2', canonicalUnit: 'mL/kg/min', decimals: 1,
    min: 10, max: 100, sources: ['manual', 'apple_health', 'health_connect'],
  },
  waist_cm: {
    key: 'waist_cm', label: 'Waist', longLabel: 'Waist', kind: 'length', canonicalUnit: 'cm', decimals: 1,
    min: 40, max: 250, sources: ['manual', 'apple_health'],
  },
  resting_hr_bpm: {
    key: 'resting_hr_bpm', label: 'Resting heart rate', longLabel: 'Resting heart rate', kind: 'heart_rate',
    canonicalUnit: 'bpm', decimals: 0, min: 25, max: 220, sources: ['manual', 'apple_health', 'health_connect'],
  },
  steps_count: {
    key: 'steps_count', label: 'Steps', longLabel: 'Steps (daily total)', kind: 'count', canonicalUnit: 'steps',
    decimals: 0, min: 0, max: 200000, sources: ['apple_health', 'health_connect'],
  },
  sleep_hours: {
    key: 'sleep_hours', label: 'Sleep', longLabel: 'Sleep (hours per night)', kind: 'hours', canonicalUnit: 'h',
    decimals: 1, min: 0, max: 24, sources: ['apple_health', 'health_connect'],
  },
  resp_rate_bpm: {
    key: 'resp_rate_bpm', label: 'Respiratory rate', longLabel: 'Respiratory rate (daily average)', kind: 'rate',
    canonicalUnit: 'br/min', decimals: 1, min: 4, max: 60, sources: ['apple_health', 'health_connect'],
  },
  lean_mass_kg: {
    key: 'lean_mass_kg', label: 'Lean body mass', longLabel: 'Lean body mass (health app estimate, not InBody muscle mass)',
    kind: 'mass', canonicalUnit: 'kg', decimals: 1, min: 10, max: 250, sources: ['apple_health', 'health_connect'],
  },
  hrv_ms: {
    key: 'hrv_ms', label: 'HRV', longLabel: 'Heart rate variability (daily average, Apple Watch)', kind: 'hrv',
    canonicalUnit: 'ms', decimals: 0, min: 1, max: 500, sources: ['apple_health', 'health_connect'],
  },
};

export const CM_PER_INCH = 2.54;
export type LengthUnit = 'cm' | 'in';

/** A coach's own metric (custom_metrics row), keyed custom:<uuid> in body_metrics and the scan values. */
export type CustomMetricKey = `custom:${string}`;
/** Any Metrics tile: one of the six built-in metrics or a coach's own. */
export type MetricTileKey = MetricKey | CustomMetricKey;

/** A built-in metric's definition, or a coach's own (customMetricDefinition). */
export interface AnyMetricDefinition {
  key: MetricTileKey;
  label: string;
  longLabel: string;
  kind: AnyMetricKind;
  /** The stored unit; for a custom metric its unit label (may be empty). */
  canonicalUnit: string;
  decimals: number;
  min: number;
  max: number;
  sources: readonly MetricSource[];
  /** True for a coach's own metric. */
  custom?: boolean;
  /** A custom metric's client when it is on one client's Metrics only; null for every client. */
  clientId?: string | null;
  /** Who made a custom metric: the coach, or the client in the app. */
  createdBy?: MetricEnteredBy;
}

/** A metric given by its built-in key or by its definition. */
export type MetricRef = MetricKey | AnyMetricDefinition;

/** A custom_metrics row as read from the database. */
/** What a coach's own metric is measured as (custom_metrics.kind). */
export const CUSTOM_METRIC_KINDS = ['length', 'weight', 'percent', 'number'] as const;
export type CustomMetricKind = (typeof CUSTOM_METRIC_KINDS)[number];
export const CUSTOM_METRIC_KIND_LABELS: Record<CustomMetricKind, string> = {
  length: 'Length',
  weight: 'Weight',
  percent: 'Percent',
  number: 'Number',
};
/** The stored unit of each kind (also its unit_label in the database); a number keeps the coach's own label. */
const KIND_STORED_UNIT: Record<Exclude<CustomMetricKind, 'number'>, string> = { length: 'cm', weight: 'kg', percent: '%' };
const KIND_TO_METRIC_KIND: Record<CustomMetricKind, AnyMetricKind> = { length: 'length', weight: 'mass', percent: 'percent', number: 'plain' };

export function isCustomMetricKind(v: unknown): v is CustomMetricKind {
  return typeof v === 'string' && (CUSTOM_METRIC_KINDS as readonly string[]).includes(v);
}

export interface CustomMetricRecord {
  id: string;
  name: string;
  /** Length, weight (stored in cm / kg and converted for each viewer), percent, or a number with its own label. */
  kind: CustomMetricKind;
  unit_label: string;
  min: number;
  max: number;
  decimals: number;
  archived_at: string | null;
  /** Only this client's Metrics; null (or not read) for every client of the workspace. */
  client_id?: string | null;
  /** Who made it ('coach' when not read: before client metrics only coaches made them). */
  created_by_role?: MetricEnteredBy;
  /** The Metrics group it shows under (body / fitness / heart_sleep / other; customMetricGroups); Other when not read. */
  metric_group?: string | null;
}

const CUSTOM_KEY = /^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isMetricKey(v: unknown): v is MetricKey {
  return typeof v === 'string' && (METRIC_KEYS as readonly string[]).includes(v);
}

export function isCustomMetricKey(v: unknown): v is CustomMetricKey {
  return typeof v === 'string' && CUSTOM_KEY.test(v);
}

export function isMetricTileKey(v: unknown): v is MetricTileKey {
  return isMetricKey(v) || isCustomMetricKey(v);
}

export const customMetricKey = (id: string): CustomMetricKey => `custom:${id}`;

/**
 * A coach's own metric as a definition, typed in by hand or on a scan. A length or weight converts like the built-in
 * ones (cm or in, kg or lb); a percent shows "%"; a number shows as stored with its own unit label.
 */
export function customMetricDefinition(c: CustomMetricRecord): AnyMetricDefinition {
  const kind: CustomMetricKind = isCustomMetricKind(c.kind) ? c.kind : 'number';
  return {
    key: customMetricKey(c.id),
    label: c.name,
    longLabel: c.name,
    kind: KIND_TO_METRIC_KIND[kind],
    canonicalUnit: kind === 'number' ? c.unit_label : KIND_STORED_UNIT[kind],
    decimals: c.decimals,
    min: c.min,
    max: c.max,
    sources: ['manual', 'inbody_scan'],
    custom: true,
    clientId: c.client_id ?? null,
    createdBy: c.created_by_role ?? 'coach',
  };
}

export type CustomMetricInput = {
  name: string;
  kind: CustomMetricKind;
  /** A number's own unit label; ignored for the other kinds (their unit is fixed). */
  unitLabel: string;
  /** The range, typed in the viewer's units (lb or in for a weight or length when the viewer uses pounds). */
  min: number;
  max: number;
  decimals: number;
};

/** A custom metric's name as typed, trimmed; or the error to show. */
export function validateCustomMetricName(input: string): { ok: true; value: string } | { ok: false; code: ErrorCode } {
  const name = String(input ?? '').trim();
  return name.length < 1 || name.length > 40 ? { ok: false, code: 'measure_name_invalid' } : { ok: true, value: name };
}

/**
 * A new custom metric as typed (the same rules as the custom_metrics table), trimmed, with the range converted to the
 * stored units (kg, cm) and the unit label the database expects; or the error to show.
 */
export function validateCustomMetric(
  input: CustomMetricInput,
  units: Units = 'kg',
): { ok: true; value: CustomMetricInput } | { ok: false; code: ErrorCode } {
  const name = validateCustomMetricName(input.name);
  if (!name.ok) return name;
  if (!isCustomMetricKind(input.kind)) return { ok: false, code: 'measure_invalid' };
  const kind = input.kind;
  const unitLabel = kind === 'number' ? String(input.unitLabel ?? '').trim() : KIND_STORED_UNIT[kind];
  const { min, max, decimals } = input;
  if (unitLabel.length > 10) return { ok: false, code: 'measure_unit_too_long' };
  if (typeof min !== 'number' || typeof max !== 'number' || !Number.isFinite(min) || !Number.isFinite(max)) {
    return { ok: false, code: 'measure_range_not_numbers' };
  }
  if (min >= max) return { ok: false, code: 'measure_range_invalid' };
  if (kind === 'percent' && (min < 0 || max > 100)) return { ok: false, code: 'measure_percent_range' };
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 2) return { ok: false, code: 'measure_invalid' };
  const probe: AnyMetricDefinition = { ...METRIC_CATALOGUE.weight_kg, kind: KIND_TO_METRIC_KIND[kind], canonicalUnit: unitLabel };
  return {
    ok: true,
    value: {
      name: name.value,
      kind,
      unitLabel,
      // Rounded outwards when converted (lb → kg, in → cm), so the limits read back as exactly what was typed and a
      // value typed at either end is always accepted.
      min: boundFromDisplay(probe, min, units, 'down'),
      max: boundFromDisplay(probe, max, units, 'up'),
      decimals,
    },
  };
}

/** The definition of a metric given by key or definition. */
export function metricDefinition(m: MetricRef): AnyMetricDefinition {
  return typeof m === 'string' ? METRIC_CATALOGUE[m] : m;
}
const defOf = metricDefinition;

export function isMetricSource(v: unknown): v is MetricSource {
  return typeof v === 'string' && (METRIC_SOURCES as readonly string[]).includes(v);
}

/** The viewer's length unit follows their weight unit: kg → cm, lb → in. */
export function lengthUnitFor(units: Units): LengthUnit {
  return units === 'kg' ? 'cm' : 'in';
}

/** The unit label a metric is shown in for this viewer: "kg", "lb", "%", "mL/kg/min", "cm", "in", "bpm" (or a custom label). */
export function metricUnit(metric: MetricRef, units: Units): string {
  const def = defOf(metric);
  if (def.kind === 'mass') return units;
  if (def.kind === 'length') return lengthUnitFor(units);
  return def.canonicalUnit;
}

/** What follows the number: "%" with no space, " kg" with one, nothing for a custom metric without a unit label. */
function unitSuffix(def: AnyMetricDefinition, units: Units): string {
  if (def.kind === 'percent') return '%';
  const unit = metricUnit(def, units);
  return unit ? ` ${unit}` : '';
}

function round(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round((value + Number.EPSILON * Math.sign(value)) * f) / f;
}

/** Stored value in the viewer's unit, unrounded. */
function convert(def: AnyMetricDefinition, stored: number, units: Units): number {
  if (def.kind === 'mass' && units === 'lb') return stored / KG_PER_LB;
  if (def.kind === 'length' && units === 'lb') return stored / CM_PER_INCH;
  return stored;
}

/** A stored value as the number shown to this viewer, rounded to the metric's decimals. */
export function metricToDisplay(metric: MetricRef, stored: number, units: Units): number {
  const def = defOf(metric);
  return round(convert(def, stored, units), def.decimals);
}

/** A number typed in the viewer's unit as the stored value (kg to 3 decimals, cm to 2, others to 2). */
export function metricFromDisplay(metric: MetricRef, shown: number, units: Units): number {
  const kind = defOf(metric).kind;
  if (kind === 'mass') return round(units === 'lb' ? shown * KG_PER_LB : shown, 3);
  if (kind === 'length') return round(units === 'lb' ? shown * CM_PER_INCH : shown, 2);
  return round(shown, kind === 'plain' ? 3 : 2);
}

/** A range end typed in the viewer's unit as a stored value, rounded down (min) or up (max) at the stored precision. */
function boundFromDisplay(def: AnyMetricDefinition, shown: number, units: Units, dir: 'down' | 'up'): number {
  const factor = units === 'lb' ? (def.kind === 'mass' ? KG_PER_LB : def.kind === 'length' ? CM_PER_INCH : 1) : 1;
  const f = 10 ** (def.kind === 'mass' || def.kind === 'plain' ? 3 : 2);
  const scaled = round(shown * factor * f, 6);
  return (dir === 'down' ? Math.floor(scaled) : Math.ceil(scaled)) / f;
}

/**
 * A range end as the number to quote in a message, in the viewer's unit, rounded inwards (the smallest up, the largest
 * down), so typing exactly what the message says is always accepted.
 */
export function metricLimitText(metric: MetricRef, stored: number, units: Units, end: 'min' | 'max'): string {
  const def = defOf(metric);
  const f = 10 ** def.decimals;
  const scaled = round(convert(def, stored, units) * f, 6);
  return text(def, (end === 'min' ? Math.ceil(scaled) : Math.floor(scaled)) / f);
}

function text(def: AnyMetricDefinition, n: number): string {
  return n.toFixed(def.decimals);
}

/**
 * A short axis label: "12.6k steps", "8k steps", "72.3 kg". Values of 1,000 or more in the viewer's unit drop to
 * thousands with at most one decimal; smaller ones read as formatMetricValue.
 */
export function formatMetricCompact(metric: MetricRef, stored: number, units: Units): string {
  const def = defOf(metric);
  const shown = metricToDisplay(def, stored, units);
  if (Math.abs(shown) < 1000) return formatMetricValue(def, stored, units);
  const k = round(shown / 1000, 1);
  return `${groupThousands(String(k))}k${unitSuffix(def, units)}`;
}

/** Read-only text for a stored value (thousands grouped: "12,597 steps"): "72.3 kg", "159.4 lb", "18.2%", "42.5 mL/kg/min", "32.3 in", "58 bpm". */
export function formatMetricValue(metric: MetricRef, stored: number, units: Units): string {
  const def = defOf(metric);
  return `${groupThousands(text(def, metricToDisplay(def, stored, units)))}${unitSuffix(def, units)}`;
}

/**
 * A change in stored units as text in the viewer's units: "−1.5 kg", "+0.4%", "−3 bpm", or "No change" when it rounds
 * to zero. Converted once from the unrounded difference.
 */
export function formatMetricDelta(metric: MetricRef, storedDelta: number, units: Units): string {
  const def = defOf(metric);
  const shown = metricToDisplay(def, storedDelta, units);
  if (shown === 0) return 'No change';
  return `${shown < 0 ? '−' : '+'}${groupThousands(text(def, Math.abs(shown)))}${unitSuffix(def, units)}`;
}

/** The number an edit box shows for a stored value (same as the read-only number, without the unit). */
export const metricInputValue = metricToDisplay;

export type ParsedMetricInput = { ok: true; value: number } | { ok: false; error: string };

/** "the waist", but "the VO2 max" (an abbreviation keeps its capitals). */
export function metricWordFor(metric: MetricRef): string {
  const label = defOf(metric).label;
  return /^[A-Z0-9]{2,}/.test(label) ? label : label.toLowerCase();
}

/** What a person typed ("80,5", " 176.4 ") in their units, as the stored value; or the plain message to show. */
export function parseMetricInput(metric: MetricRef, input: string, units: Units): ParsedMetricInput {
  const def = defOf(metric);
  const t = typedNumberText(input);
  const name = metricWordFor(def);
  if (t === '') return { ok: false, error: `Enter the ${name}.` };
  const number = def.min < 0 ? /^-?(?:\d+(?:\.\d*)?|\.\d+)$/ : /^(?:\d+(?:\.\d*)?|\.\d+)$/;
  if (!number.test(t)) return { ok: false, error: `Enter the ${name} as a number.` };
  const value = metricFromDisplay(def, Number(t), units);
  if (value < def.min || value > def.max) {
    const lo = metricLimitText(def, def.min, units, 'min');
    const hi = metricLimitText(def, def.max, units, 'max');
    return { ok: false, error: `Enter a ${name} between ${lo} and ${hi}${unitSuffix(def, units)}.` };
  }
  return { ok: true, value };
}

/** Inclusive range check for a stored value. */
export function isMetricInRange(metric: MetricRef, stored: number): boolean {
  const def = defOf(metric);
  return Number.isFinite(stored) && stored >= def.min && stored <= def.max;
}

/** True when a value of this metric can come from this source (e.g. Apple Health has no skeletal muscle mass). */
export function metricAllowsSource(metric: MetricRef, source: MetricSource): boolean {
  return defOf(metric).sources.includes(source);
}
