import { KG_PER_LB } from '../units/units';
import type { Units } from '../units/units';
import { customMetricDefinition, metricFromDisplay, metricInputValue, metricLimitText, metricUnit } from '../metrics/catalogue';
import type { CustomMetricRecord } from '../metrics/catalogue';
import { BUILT_IN_METRIC_KEYS, METRICS, fromDisplay, isInRange, toInputValue } from './metrics';
import type { BuiltInMetricKey } from './metrics';

/**
 * The InBody scan form, shared by the coach website (Add a scan) and the client app (You → Metrics → InBody scan, and
 * an InBody scan task on Today): the same fields in the same order, the same units, ranges and error texts. The
 * database checks the same ranges again (save_body_measurement).
 */
export type CustomMetric = CustomMetricRecord;

export type ScanField = {
  key: string;
  label: string;
  /** A whole number (visceral fat level, InBody score): a number keypad, and "7.5" is refused. */
  whole?: boolean;
  /** Folded under "Segmental lean" (optional). */
  group?: 'segmental';
};

export const customKey = (id: string) => `custom:${id}`;

/**
 * The InBody fields a workspace's scan form shows when its coach hasn't chosen (table scan_field_settings, migration
 * 20261205300000_client_inbody_scan.sql): the seven the form always had. Body fat mass, total body water, InBody score
 * and segmental lean start off.
 */
export const DEFAULT_SCAN_FIELDS: readonly BuiltInMetricKey[] = ['weight_kg', 'body_fat_pct', 'smm_kg', 'lbm_kg', 'bmi', 'bmr_kcal', 'visceral_fat'];

/** The coach's choice as stored (any order, unknown keys and repeats dropped), or the default when none (or none valid). */
export function scanFieldChoice(stored: readonly string[] | null | undefined): BuiltInMetricKey[] {
  const on = new Set(stored ?? []);
  const picked = BUILT_IN_METRIC_KEYS.filter((k) => on.has(k));
  return picked.length > 0 ? picked : [...DEFAULT_SCAN_FIELDS];
}

/** Every InBody field with its label and whether the coach has it on (the "Fields" list). */
export function scanFieldToggles(stored: readonly string[] | null | undefined, units: Units): { key: BuiltInMetricKey; label: string; on: boolean; group?: 'segmental' }[] {
  const on = new Set(scanFieldChoice(stored));
  return BUILT_IN_METRIC_KEYS.map((key) => {
    const group = METRICS[key].group;
    return { key, label: group ? segmentalChoiceLabel(key, units) : builtInLabel(key, units), on: on.has(key), ...(group ? { group } : {}) };
  });
}

/** "Segmental lean: right arm (kg)": the field named once, for the Fields list. */
function segmentalChoiceLabel(key: BuiltInMetricKey, units: Units): string {
  const part = METRICS[key].label.replace(/ lean$/, '').toLowerCase();
  return `Segmental lean: ${part} (${units})`;
}

/** "Arm (in)" for a length seen in pounds, "Water (%)", "Push-ups (reps)", or just the name. */
function customLabel(c: CustomMetric, units: Units): string {
  const unit = metricUnit(customMetricDefinition(c), units);
  return unit ? `${c.name} (${unit})` : c.name;
}

/** A length or weight converts between the stored cm / kg and the coach's units; percent and number don't. */
const converts = (c: CustomMetric | undefined): c is CustomMetric => c !== undefined && (c.kind === 'length' || c.kind === 'weight');

function builtInLabel(key: BuiltInMetricKey, units: Units): string {
  const def = METRICS[key];
  if (def.mass) return `${def.label} (${units})`;
  if (def.unit) return `${def.label} (${def.unit})`;
  return def.label;
}

/**
 * The fields of the scan form, in order: the InBody results-sheet measures the coach has on (`enabled`, default all;
 * segmental lean last, grouped). Custom measures are not part of a scan (owner, 5 Dec 2026: they live on Metrics). A
 * field that is off, or a custom measure, shows only when the scan being edited (`keep`: its keys) already has a value
 * for it, so saving the edit keeps it.
 */
export function scanFields(
  customs: ReadonlyArray<CustomMetric>,
  units: Units,
  keep: ReadonlySet<string> = new Set(),
  enabled: readonly string[] = BUILT_IN_METRIC_KEYS,
): ScanField[] {
  const on = new Set(enabled);
  return [
    ...BUILT_IN_METRIC_KEYS.filter((key) => on.has(key) || keep.has(key)).map((key): ScanField => {
      const def = METRICS[key];
      return { key, label: builtInLabel(key, units), ...(def.whole ? { whole: true } : {}), ...(def.group ? { group: def.group } : {}) };
    }),
    ...customs.filter((c) => keep.has(customKey(c.id))).map((c) => ({ key: customKey(c.id), label: customLabel(c, units) })),
  ];
}

/** Text for the input boxes of a saved scan (stored values shown in the viewer's units). */
export function inputsFor(values: Readonly<Record<string, number>>, units: Units, customs: ReadonlyArray<CustomMetric> = []): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([key, v]) => [key, shown(key, v, units, customs)]));
}

export type ScanParse =
  | { ok: true; values: Record<string, number> }
  | { ok: false; errors: Record<string, string>; form?: string };

/**
 * Turns what was typed (in the viewer's units: the coach's on the website, the client's in the app) into stored values. Blank boxes are left out. A box left exactly as
 * the edit started keeps its stored value, so saving an edit does not nudge numbers through the lb rounding.
 */
export function parseScanForm(
  inputs: Readonly<Record<string, string>>,
  fields: ReadonlyArray<ScanField>,
  customs: ReadonlyArray<CustomMetric>,
  units: Units,
  original?: { values: Readonly<Record<string, number>>; inputs: Readonly<Record<string, string>> },
): ScanParse {
  const values: Record<string, number> = {};
  const errors: Record<string, string> = {};
  for (const { key, label, whole } of fields) {
    const text = (inputs[key] ?? '').trim().replace(',', '.');
    if (text === '') continue;
    const kept = original?.values[key];
    if (kept !== undefined && original?.inputs[key] === text) {
      values[key] = kept;
      continue;
    }
    const typed = /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(text) ? Number(text) : Number.NaN;
    if (whole && !Number.isInteger(typed)) {
      const def = METRICS[key as BuiltInMetricKey];
      errors[key] = `${label}: enter a whole number from ${def.min} to ${def.max}, like ${Math.min(def.max, Math.max(def.min, 2))}.`;
      continue;
    }
    if (!Number.isFinite(typed)) {
      errors[key] = `${label}: enter a number.`;
      continue;
    }
    const custom = key.startsWith('custom:') ? customs.find((c) => customKey(c.id) === key) : undefined;
    const stored = converts(custom) ? metricFromDisplay(customMetricDefinition(custom), typed, units) : fromDisplay(key, typed, units);
    if (!isInRange(key, stored, custom)) {
      const def = custom ?? (Object.hasOwn(METRICS, key) ? METRICS[key as BuiltInMetricKey] : undefined);
      const range = def ? `${limit(key, def.min, units, custom, 'min')} and ${limit(key, def.max, units, custom, 'max')}` : 'the allowed range';
      errors[key] = `${label} must be between ${range}.`;
      continue;
    }
    values[key] = stored;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  if (Object.keys(values).length === 0) return { ok: false, errors: {}, form: 'Enter at least one value.' };
  return { ok: true, values };
}

/**
 * A range end to quote in an error, rounded inwards (the smallest up, the largest down) like parseMetricInput, so
 * typing exactly the quoted number is always accepted. Mass in lb shows 1 decimal; other built-ins are quoted as stored.
 */
function limit(key: string, value: number, units: Units, custom: CustomMetric | undefined, end: 'min' | 'max'): string {
  if (custom) return converts(custom) ? metricLimitText(customMetricDefinition(custom), value, units, end) : String(value);
  const mass = Object.hasOwn(METRICS, key) && METRICS[key as BuiltInMetricKey].mass;
  if (!mass || units !== 'lb') return String(value);
  const tenths = Math.round((value / KG_PER_LB) * 10 * 1e6) / 1e6;
  return String((end === 'min' ? Math.ceil(tenths) : Math.floor(tenths)) / 10);
}

/** A value the way the form shows it, without a unit label (the field label already has it). */
function shown(key: string, value: number, units: Units, customs: ReadonlyArray<CustomMetric>): string {
  const custom = key.startsWith('custom:') ? customs.find((c) => customKey(c.id) === key) : undefined;
  return String(converts(custom) ? metricInputValue(customMetricDefinition(custom), value, units) : toInputValue(key, value, units));
}
