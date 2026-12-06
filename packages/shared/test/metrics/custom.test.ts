import { describe, expect, it } from 'vitest';
import {
  METRIC_CATALOGUE,
  customMetricDefinition,
  formatMetricDelta,
  formatMetricValue,
  isCustomMetricKey,
  isMetricInRange,
  isMetricTileKey,
  metricLimitText,
  metricToDisplay,
  metricUnit,
  parseMetricInput,
  validateCustomMetric,
} from '../../src/metrics/catalogue';
import { metricValueParts } from '../../src/metrics/card';
import { metricSummary, toMetricEntries, toMetricTileEntries } from '../../src/metrics/summary';
import type { MetricEntryRow } from '../../src/metrics/summary';

const ID = '0b7a3c4e-1f2d-4a5b-9c8d-7e6f5a4b3c2d';
const hip = customMetricDefinition({ id: ID, name: 'Hip', unit_label: 'cm', min: 40, max: 200, decimals: 1, kind: 'number', archived_at: null });
const steps = customMetricDefinition({ id: ID, name: 'Push-ups', unit_label: '', min: 0, max: 500, decimals: 0, kind: 'number', archived_at: null });

describe('custom metric keys', () => {
  it('accepts custom:<uuid> only', () => {
    expect(isCustomMetricKey(`custom:${ID}`)).toBe(true);
    expect(isCustomMetricKey('custom:nope')).toBe(false);
    expect(isCustomMetricKey(`custom:${ID.toUpperCase()}`)).toBe(false);
    expect(isCustomMetricKey('weight_kg')).toBe(false);
    expect(isMetricTileKey('weight_kg')).toBe(true);
    expect(isMetricTileKey(`custom:${ID}`)).toBe(true);
    expect(isMetricTileKey('steps')).toBe(false);
  });
});

describe('customMetricDefinition', () => {
  it('turns a custom_metrics row into a definition with no unit conversion', () => {
    expect(hip).toEqual({
      key: `custom:${ID}`, label: 'Hip', longLabel: 'Hip', kind: 'plain', canonicalUnit: 'cm', decimals: 1, min: 40, max: 200,
      sources: ['manual', 'inbody_scan'], custom: true, clientId: null, createdBy: 'coach',
    });
  });

  it('carries who made it and for which client', () => {
    const own = customMetricDefinition({
      id: ID, name: 'Calf', unit_label: 'cm', min: 1, max: 300, decimals: 1, kind: 'length', archived_at: null,
      client_id: 'client-1', created_by_role: 'client',
    });
    expect(own).toMatchObject({ clientId: 'client-1', createdBy: 'client' });
  });
});

describe('what a custom metric is measured as', () => {
  const rec = (kind: 'length' | 'weight' | 'percent' | 'number', unit_label: string) =>
    customMetricDefinition({ id: ID, name: 'Arm', kind, unit_label, min: 10, max: 100, decimals: 1, archived_at: null });
  it('a length is stored in cm and shown in cm or in, like the waist', () => {
    const arm = rec('length', 'cm');
    expect(formatMetricValue(arm, 35.56, 'kg')).toBe('35.6 cm');
    expect(formatMetricValue(arm, 35.56, 'lb')).toBe('14.0 in');
    expect(parseMetricInput(arm, '14', 'lb')).toEqual({ ok: true, value: 35.56 });
  });
  it('a weight is stored in kg and shown in kg or lb', () => {
    const leg = rec('weight', 'kg');
    expect(formatMetricValue(leg, 10, 'lb')).toBe('22.0 lb');
    expect(metricUnit(leg, 'kg')).toBe('kg');
  });
  it('a percent shows %, a number its own label', () => {
    expect(formatMetricValue(rec('percent', '%'), 55.25, 'lb')).toBe('55.3%');
    expect(formatMetricValue(rec('number', 'reps'), 12, 'lb')).toBe('12.0 reps');
  });
  it('validates the range in the viewer’s units and stores it in kg or cm', () => {
    const w = validateCustomMetric({ name: 'Leg', kind: 'weight', unitLabel: 'ignored', min: 10, max: 100, decimals: 1 }, 'lb');
    expect(w).toEqual({ ok: true, value: { name: 'Leg', kind: 'weight', unitLabel: 'kg', min: 4.535, max: 45.36, decimals: 1 } });
    const l = validateCustomMetric({ name: 'Arm', kind: 'length', unitLabel: '', min: 4, max: 20, decimals: 1 }, 'lb');
    expect(l).toMatchObject({ ok: true, value: { unitLabel: 'cm', min: 10.16, max: 50.8 } });
    expect(validateCustomMetric({ name: 'Water', kind: 'percent', unitLabel: '', min: 0, max: 120, decimals: 1 }))
      .toEqual({ ok: false, code: 'measure_percent_range' });
    expect(validateCustomMetric({ name: 'Water', kind: 'percent', unitLabel: '', min: 20, max: 80, decimals: 1 }))
      .toMatchObject({ ok: true, value: { unitLabel: '%', min: 20, max: 80 } });
    expect(validateCustomMetric({ name: 'X', kind: 'volume' as never, unitLabel: '', min: 1, max: 2, decimals: 1 }))
      .toEqual({ ok: false, code: 'measure_invalid' });
  });
});

describe('formatting a custom metric', () => {
  it('shows its own unit, never converted to inches for lb viewers', () => {
    expect(metricUnit(hip, 'lb')).toBe('cm');
    expect(metricToDisplay(hip, 98.46, 'lb')).toBe(98.5);
    expect(formatMetricValue(hip, 98.46, 'lb')).toBe('98.5 cm');
    expect(formatMetricDelta(hip, -1.24, 'kg')).toBe('−1.2 cm');
    expect(metricValueParts(hip, 98, 'kg')).toEqual({ value: '98.0', unit: 'cm' });
  });
  it('shows just the number without a unit label', () => {
    expect(formatMetricValue(steps, 42, 'kg')).toBe('42');
    expect(formatMetricDelta(steps, 3, 'kg')).toBe('+3');
  });
  it('still formats built-in metrics by key or definition', () => {
    expect(formatMetricValue('weight_kg', 72.3, 'kg')).toBe('72.3 kg');
    expect(formatMetricValue(METRIC_CATALOGUE.waist_cm, 81.28, 'lb')).toBe('32.0 in');
  });
});

describe('parseMetricInput for a custom metric', () => {
  it('parses within its own range', () => {
    expect(parseMetricInput(hip, '98,5', 'lb')).toEqual({ ok: true, value: 98.5 });
    expect(parseMetricInput(hip, '201', 'kg')).toEqual({ ok: false, error: 'Enter a hip between 40.0 and 200.0 cm.' });
    expect(parseMetricInput(steps, '', 'kg')).toEqual({ ok: false, error: 'Enter the push-ups.' });
    expect(parseMetricInput(steps, '600', 'kg')).toEqual({ ok: false, error: 'Enter a push-ups between 0 and 500.' });
  });
  it('takes negative numbers only when the range allows them', () => {
    const delta = customMetricDefinition({ id: ID, name: 'Gap', unit_label: 'cm', min: -10, max: 10, decimals: 1, kind: 'number', archived_at: null });
    expect(parseMetricInput(delta, '-2.5', 'kg')).toEqual({ ok: true, value: -2.5 });
    expect(parseMetricInput(hip, '-2', 'kg')).toEqual({ ok: false, error: 'Enter the hip as a number.' });
  });
  it('reads the iPad keyboard comma: thousands groups, a decimal comma, refuses the ambiguous (PR #211)', () => {
    const daily = customMetricDefinition({ id: ID, name: 'Daily steps', unit_label: 'steps', min: 0, max: 50000, decimals: 0, kind: 'number', archived_at: null });
    expect(parseMetricInput(daily, '9,000', 'kg')).toEqual({ ok: true, value: 9000 });
    expect(parseMetricInput(daily, '12,345', 'kg')).toEqual({ ok: true, value: 12345 });
    expect(parseMetricInput(hip, '80,5', 'kg')).toEqual({ ok: true, value: 80.5 });
    expect(parseMetricInput(daily, '1,234,5', 'kg')).toEqual({ ok: false, error: 'Enter the daily steps as a number.' });
    expect(parseMetricInput(daily, '1.200,5', 'kg')).toEqual({ ok: false, error: 'Enter the daily steps as a number.' });
    expect(parseMetricInput(daily, '1e3', 'kg')).toEqual({ ok: false, error: 'Enter the daily steps as a number.' });
  });
  it('checks the range', () => {
    expect(isMetricInRange(hip, 40)).toBe(true);
    expect(isMetricInRange(hip, 39.9)).toBe(false);
  });
});

describe('validateCustomMetric', () => {
  it('trims and accepts a good one', () => {
    expect(validateCustomMetric({ name: '  Hip ', kind: 'number', unitLabel: ' cm ', min: 40, max: 200, decimals: 1 })).toEqual({
      ok: true, value: { name: 'Hip', kind: 'number', unitLabel: 'cm', min: 40, max: 200, decimals: 1 },
    });
  });
  it('names what is wrong', () => {
    const base = { name: 'Hip', kind: 'number' as const, unitLabel: 'cm', min: 40, max: 200, decimals: 1 };
    expect(validateCustomMetric({ ...base, name: ' ' })).toEqual({ ok: false, code: 'measure_name_invalid' });
    expect(validateCustomMetric({ ...base, name: 'x'.repeat(41) })).toEqual({ ok: false, code: 'measure_name_invalid' });
    expect(validateCustomMetric({ ...base, unitLabel: 'x'.repeat(11) })).toEqual({ ok: false, code: 'measure_unit_too_long' });
    expect(validateCustomMetric({ ...base, min: 200 })).toEqual({ ok: false, code: 'measure_range_invalid' });
    expect(validateCustomMetric({ ...base, max: Number.NaN })).toEqual({ ok: false, code: 'measure_range_not_numbers' });
    expect(validateCustomMetric({ ...base, decimals: 3 })).toEqual({ ok: false, code: 'measure_invalid' });
    expect(validateCustomMetric({ ...base, decimals: 2 }).ok).toBe(true);
  });
});

describe('a converted range reads back exactly as typed', () => {
  const made = (kind: 'weight' | 'length', min: number, max: number, decimals: number) => {
    const r = validateCustomMetric({ name: 'Leg', kind, unitLabel: '', min, max, decimals }, 'lb');
    if (!r.ok) throw new Error(r.code);
    return customMetricDefinition({ id: ID, name: 'Leg', kind, unit_label: r.value.unitLabel, min: r.value.min, max: r.value.max, decimals, archived_at: null });
  };
  it('10–100 lb gives the message 10 and 100, and both ends are accepted', () => {
    const leg = made('weight', 10, 100, 0);
    expect(parseMetricInput(leg, '200', 'lb')).toEqual({ ok: false, error: 'Enter a leg between 10 and 100 lb.' });
    expect(parseMetricInput(leg, '10', 'lb').ok).toBe(true);
    expect(parseMetricInput(leg, '100', 'lb').ok).toBe(true);
  });
  it('the same with 1 decimal, and for a length in inches', () => {
    const leg = made('weight', 10, 100, 1);
    expect(parseMetricInput(leg, '9', 'lb')).toEqual({ ok: false, error: 'Enter a leg between 10.0 and 100.0 lb.' });
    expect(parseMetricInput(leg, '10.0', 'lb').ok).toBe(true);
    expect(parseMetricInput(leg, '100.0', 'lb').ok).toBe(true);
    const arm = made('length', 3.3, 47.7, 1);
    expect(parseMetricInput(arm, '50', 'lb')).toEqual({ ok: false, error: 'Enter a leg between 3.3 and 47.7 in.' });
    expect(parseMetricInput(arm, '3.3', 'lb').ok).toBe(true);
    expect(parseMetricInput(arm, '47.7', 'lb').ok).toBe(true);
  });
  it('quotes limits rounded inwards', () => {
    expect(metricLimitText('smm_kg', 5, 'lb', 'min')).toBe('11.1');
    expect(metricLimitText('smm_kg', 120, 'lb', 'max')).toBe('264.5');
  });
});

describe('entries with custom metrics', () => {
  const row = (metric_key: string): MetricEntryRow => ({
    origin: 'body_metrics', id: 'r1', metric_key, value: '98.5', measured_on: '2026-11-01', measured_at: null,
    created_at: '2026-11-01T09:00:00Z', source: 'manual', entered_by_role: 'coach', external_id: null,
  });
  it('the opt-in reader keeps custom rows; the old one still drops them', () => {
    const rows = [row('weight_kg'), row(`custom:${ID}`), row('custom:bad'), row('steps')];
    expect(toMetricEntries(rows).map((e) => e.metricKey)).toEqual(['weight_kg']);
    expect(toMetricTileEntries(rows).map((e) => e.metricKey)).toEqual(['weight_kg', `custom:${ID}`]);
  });
  it('summarises a custom metric', () => {
    const entries = toMetricTileEntries([row(`custom:${ID}`)]);
    expect(metricSummary(entries, `custom:${ID}`, 'all', '2026-11-19').latest?.value).toBe(98.5);
  });
});
