import { describe, expect, it } from 'vitest';
import {
  METRIC_CATALOGUE,
  customMetricDefinition,
  formatMetricDelta,
  formatMetricValue,
  isCustomMetricKey,
  isMetricInRange,
  isMetricTileKey,
  metricToDisplay,
  metricUnit,
  parseMetricInput,
  validateCustomMetric,
} from '../../src/metrics/catalogue';
import { metricValueParts } from '../../src/metrics/card';
import { metricSummary, toMetricEntries, toMetricTileEntries } from '../../src/metrics/summary';
import type { MetricEntryRow } from '../../src/metrics/summary';

const ID = '0b7a3c4e-1f2d-4a5b-9c8d-7e6f5a4b3c2d';
const hip = customMetricDefinition({ id: ID, name: 'Hip', unit_label: 'cm', min: 40, max: 200, decimals: 1, archived_at: null });
const steps = customMetricDefinition({ id: ID, name: 'Push-ups', unit_label: '', min: 0, max: 500, decimals: 0, archived_at: null });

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
      sources: ['manual', 'inbody_scan'], custom: true,
    });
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
    const delta = customMetricDefinition({ id: ID, name: 'Gap', unit_label: 'cm', min: -10, max: 10, decimals: 1, archived_at: null });
    expect(parseMetricInput(delta, '-2.5', 'kg')).toEqual({ ok: true, value: -2.5 });
    expect(parseMetricInput(hip, '-2', 'kg')).toEqual({ ok: false, error: 'Enter the hip as a number.' });
  });
  it('checks the range', () => {
    expect(isMetricInRange(hip, 40)).toBe(true);
    expect(isMetricInRange(hip, 39.9)).toBe(false);
  });
});

describe('validateCustomMetric', () => {
  it('trims and accepts a good one', () => {
    expect(validateCustomMetric({ name: '  Hip ', unitLabel: ' cm ', min: 40, max: 200, decimals: 1 })).toEqual({
      ok: true, value: { name: 'Hip', unitLabel: 'cm', min: 40, max: 200, decimals: 1 },
    });
  });
  it('names what is wrong', () => {
    const base = { name: 'Hip', unitLabel: 'cm', min: 40, max: 200, decimals: 1 };
    expect(validateCustomMetric({ ...base, name: ' ' })).toEqual({ ok: false, code: 'measure_name_invalid' });
    expect(validateCustomMetric({ ...base, name: 'x'.repeat(41) })).toEqual({ ok: false, code: 'measure_name_invalid' });
    expect(validateCustomMetric({ ...base, unitLabel: 'x'.repeat(11) })).toEqual({ ok: false, code: 'measure_unit_too_long' });
    expect(validateCustomMetric({ ...base, min: 200 })).toEqual({ ok: false, code: 'measure_range_invalid' });
    expect(validateCustomMetric({ ...base, max: Number.NaN })).toEqual({ ok: false, code: 'measure_range_not_numbers' });
    expect(validateCustomMetric({ ...base, decimals: 3 })).toEqual({ ok: false, code: 'measure_invalid' });
    expect(validateCustomMetric({ ...base, decimals: 2 }).ok).toBe(true);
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
