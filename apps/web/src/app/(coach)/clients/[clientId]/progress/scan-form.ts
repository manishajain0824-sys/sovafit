import { BUILT_IN_METRIC_KEYS, KG_PER_LB, METRICS, customMetricDefinition, fromDisplay, isInRange, metricFromDisplay, metricInputValue, metricLimitText, metricUnit, toInputValue } from '@caltracker/shared';
import type { BuiltInMetricKey, CustomMetricRecord, Units } from '@caltracker/shared';

export type CustomMetric = CustomMetricRecord;

export type ScanField = { key: string; label: string };

export const customKey = (id: string) => `custom:${id}`;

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
 * The fields of the scan form, in order: the standard measures, then the workspace's custom ones. An archived custom
 * measure, or one the client made, is listed only when the scan being edited already has a value for it (so saving the
 * edit never drops that value); otherwise a client-made metric never is.
 */
export function scanFields(customs: ReadonlyArray<CustomMetric>, units: Units, keepArchived: ReadonlySet<string> = new Set()): ScanField[] {
  return [
    ...BUILT_IN_METRIC_KEYS.map((key) => ({ key, label: builtInLabel(key, units) })),
    ...customs
      .filter((c) => keepArchived.has(customKey(c.id)) || ((c.created_by_role ?? 'coach') === 'coach' && c.archived_at === null))
      .map((c) => ({ key: customKey(c.id), label: customLabel(c, units) })),
  ];
}

/** Text for the input boxes of a saved scan (stored values shown in the coach's units). */
export function inputsFor(values: Readonly<Record<string, number>>, units: Units, customs: ReadonlyArray<CustomMetric> = []): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([key, v]) => [key, shown(key, v, units, customs)]));
}

export type ScanParse =
  | { ok: true; values: Record<string, number> }
  | { ok: false; errors: Record<string, string>; form?: string };

/**
 * Turns what was typed (in the coach's units) into stored values. Blank boxes are left out. A box left exactly as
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
  for (const { key, label } of fields) {
    const text = (inputs[key] ?? '').trim();
    if (text === '') continue;
    const kept = original?.values[key];
    if (kept !== undefined && original?.inputs[key] === text) {
      values[key] = kept;
      continue;
    }
    const typed = Number(text);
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

export const PRINTOUT_ERROR = 'Printouts must be an image or a PDF under 5 MB.';
export const MAX_PRINTOUT_BYTES = 5 * 1024 * 1024;
