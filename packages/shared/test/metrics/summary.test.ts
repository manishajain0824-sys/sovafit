import { describe, expect, it } from 'vitest';
import {
  METRIC_RANGES,
  canDeleteMetricEntry,
  canEditMetricEntry,
  metricChartEntries,
  metricDailyEntries,
  metricSummary,
  metricsSummary,
  toMetricEntries,
  toMetricEntry,
} from '../../src/metrics/summary';
import type { MetricEntry, MetricEntryRow } from '../../src/metrics/summary';
import { METRIC_KEYS } from '../../src/metrics/catalogue';

const today = '2026-11-19';
let n = 0;
const entry = (over: Partial<MetricEntry>): MetricEntry => ({
  origin: 'body_metrics',
  id: `id-${++n}`,
  metricKey: 'weight_kg',
  value: 80,
  measuredOn: '2026-11-01',
  measuredAt: null,
  createdAt: '2026-11-01T09:00:00Z',
  source: 'manual',
  enteredBy: 'client',
  externalId: null,
  ...over,
});
const row = (over: Partial<MetricEntryRow>): MetricEntryRow => ({
  origin: 'body_measurements',
  id: 'm1',
  metric_key: 'weight_kg',
  value: '80.500',
  measured_on: '2026-10-01',
  measured_at: null,
  created_at: '2026-10-01T09:00:00Z',
  source: 'inbody_scan',
  entered_by_role: 'coach',
  external_id: null,
  ...over,
});

describe('toMetricEntry', () => {
  it('reads a view row (numeric comes back as text)', () => {
    expect(toMetricEntry(row({}))).toEqual({
      origin: 'body_measurements', id: 'm1', metricKey: 'weight_kg', value: 80.5, measuredOn: '2026-10-01',
      measuredAt: null, createdAt: '2026-10-01T09:00:00Z', source: 'inbody_scan', enteredBy: 'coach', externalId: null,
    });
  });

  it('leaves out rows this version does not know, instead of failing', () => {
    expect(toMetricEntry(row({ metric_key: 'steps' }))).toBe(null);
    expect(toMetricEntry(row({ source: 'garmin' }))).toBe(null);
    expect(toMetricEntry(row({ origin: 'other' }))).toBe(null);
    expect(toMetricEntry(row({ value: null }))).toBe(null);
    expect(toMetricEntry(row({ value: 'abc' }))).toBe(null);
    expect(toMetricEntry(row({ entered_by_role: null }))).toBe(null);
    expect(toMetricEntries([row({}), row({ metric_key: 'bmi' })])).toHaveLength(1);
  });
});

describe('metricDailyEntries', () => {
  it('keeps one value per day, oldest first', () => {
    const daily = metricDailyEntries(
      [
        entry({ measuredOn: '2026-11-02', value: 79, createdAt: '2026-11-02T08:00:00Z' }),
        entry({ measuredOn: '2026-11-01', value: 81 }),
        entry({ measuredOn: '2026-11-02', value: 78.5, createdAt: '2026-11-02T20:00:00Z' }),
        entry({ metricKey: 'waist_cm', value: 80 }),
      ],
      'weight_kg',
    );
    expect(daily.map((e) => [e.measuredOn, e.value])).toEqual([['2026-11-01', 81], ['2026-11-02', 78.5]]);
  });

  it('prefers a value someone entered over an Apple Health import of the same day', () => {
    const daily = metricDailyEntries(
      [
        entry({ source: 'inbody_scan', enteredBy: 'coach', value: 80, createdAt: '2026-11-01T09:00:00Z' }),
        entry({ source: 'apple_health', value: 79, measuredAt: '2026-11-01T22:00:00Z', createdAt: '2026-11-02T01:00:00Z' }),
      ],
      'weight_kg',
    );
    expect(daily.map((e) => e.value)).toEqual([80]);
  });

  it('prefers a value someone entered over a Health Connect import of the same day', () => {
    const daily = metricDailyEntries(
      [
        entry({ source: 'manual', enteredBy: 'client', value: 81, createdAt: '2026-11-01T09:00:00Z' }),
        entry({ source: 'health_connect', value: 79, measuredAt: '2026-11-01T22:00:00Z', createdAt: '2026-11-02T01:00:00Z' }),
      ],
      'weight_kg',
    );
    expect(daily.map((e) => e.value)).toEqual([81]);
  });

  it('orders Apple Health samples of one day by their measured time', () => {
    const daily = metricDailyEntries(
      [
        entry({ source: 'apple_health', value: 79, measuredAt: '2026-11-01T22:00:00Z', createdAt: '2026-11-02T01:00:00Z' }),
        entry({ source: 'apple_health', value: 80, measuredAt: '2026-11-01T07:00:00Z', createdAt: '2026-11-02T01:00:00Z' }),
      ],
      'weight_kg',
    );
    expect(daily.map((e) => e.value)).toEqual([79]);
  });
});

describe('metricSummary', () => {
  const entries = [
    entry({ measuredOn: '2026-11-15', value: 78 }),
    entry({ measuredOn: '2026-10-01', value: 80 }),
    entry({ measuredOn: '2026-06-01', value: 84 }),
    entry({ measuredOn: '2025-06-01', value: 90 }),
  ];

  it('uses the 3 month, 1 year and all ranges', () => {
    expect(METRIC_RANGES).toEqual(['3m', '1y', 'all']);
  });

  it('gives the latest value, the change over the range and the points', () => {
    const s3 = metricSummary(entries, 'weight_kg', '3m', today);
    expect(s3.latest?.value).toBe(78);
    expect(s3.change).toBe(-2);
    expect(s3.changeFrom).toBe('2026-10-01');
    expect(s3.points).toEqual([{ date: '2026-10-01', value: 80 }, { date: '2026-11-15', value: 78 }]);
    expect(metricSummary(entries, 'weight_kg', '1y', today).change).toBe(-6);
    expect(metricSummary(entries, 'weight_kg', 'all', today).change).toBe(-12);
  });

  it('keeps the latest value when the range has none, with no change', () => {
    const old = [entry({ measuredOn: '2025-01-01', value: 70 })];
    const s = metricSummary(old, 'weight_kg', '3m', today);
    expect(s.latest?.value).toBe(70);
    expect(s.change).toBe(null);
    expect(s.changeFrom).toBe(null);
    expect(s.points).toEqual([]);
  });

  it('avoids floating point noise in the change', () => {
    const s = metricSummary([entry({ measuredOn: '2026-11-01', value: 80.1 }), entry({ measuredOn: '2026-11-02', value: 80.3 })],
      'weight_kg', 'all', today);
    expect(s.change).toBe(0.2);
  });

  it("leaves today's partial daily total (steps, sleep) out of the change, but keeps its point", () => {
    const steps = [
      entry({ metricKey: 'steps_count', source: 'apple_health', measuredOn: '2026-11-17', value: 10000 }),
      entry({ metricKey: 'steps_count', source: 'apple_health', measuredOn: '2026-11-18', value: 12500 }),
      entry({ metricKey: 'steps_count', source: 'apple_health', measuredOn: today, value: 3000 }),
    ];
    const s = metricSummary(steps, 'steps_count', '3m', today);
    expect(s.partialToday).toBe(true);
    expect(s.change).toBe(2500);
    expect(s.latest?.value).toBe(3000);
    expect(s.points.at(-1)).toEqual({ date: today, value: 3000 });
    // Only yesterday and today: no complete pair, so no change.
    expect(metricSummary(steps.slice(1), 'steps_count', '3m', today).change).toBe(null);
    // Before today's value arrives, the change runs to the latest day as usual.
    expect(metricSummary(steps.slice(0, 2), 'steps_count', '3m', today)).toMatchObject({ change: 2500, partialToday: false });
  });

  it("still compares today's value of a metric that is not a daily total", () => {
    const s = metricSummary([entry({ measuredOn: '2026-11-01', value: 80 }), entry({ measuredOn: today, value: 79 })], 'weight_kg', '3m', today);
    expect(s).toMatchObject({ change: -1, partialToday: false });
  });

  it('gives every card in catalogue order, empty ones included', () => {
    const all = metricsSummary(entries, '3m', today);
    expect(all.map((s) => s.key)).toEqual([...METRIC_KEYS]);
    expect(all[3]).toEqual({ key: 'vo2_max', latest: null, change: null, changeFrom: null, partialToday: false, points: [] });
  });
});

describe('canEditMetricEntry', () => {
  const clientManual = entry({ enteredBy: 'client' });
  const coachManual = entry({ enteredBy: 'coach' });
  const clientAppleHealth = entry({ source: 'apple_health', enteredBy: 'client' });
  const scanValue = entry({ origin: 'body_measurements', source: 'inbody_scan', enteredBy: 'coach' });

  it('the client edits only their own manual Metrics entries', () => {
    expect(canEditMetricEntry(clientManual, 'client')).toBe(true);
    expect(canEditMetricEntry(coachManual, 'client')).toBe(false);
    expect(canEditMetricEntry(clientAppleHealth, 'client')).toBe(false);
  });

  it('the coach may edit any manual Metrics entry, not Apple Health or scans', () => {
    expect(canEditMetricEntry(clientManual, 'coach')).toBe(true);
    expect(canEditMetricEntry(coachManual, 'coach')).toBe(true);
    expect(canEditMetricEntry(clientAppleHealth, 'coach')).toBe(false);
    expect(canEditMetricEntry(scanValue, 'coach')).toBe(false);
  });

  it('canDeleteMetricEntry', () => {
    expect(canDeleteMetricEntry(clientAppleHealth, 'coach')).toBe(true);
    expect(canDeleteMetricEntry(clientAppleHealth, 'client')).toBe(true);
    expect(canDeleteMetricEntry(clientManual, 'coach')).toBe(true);
    expect(canDeleteMetricEntry(coachManual, 'coach')).toBe(true);
    expect(canDeleteMetricEntry(clientManual, 'client')).toBe(true);
    expect(canDeleteMetricEntry(coachManual, 'client')).toBe(false);
    expect(canDeleteMetricEntry(scanValue, 'coach')).toBe(false);
    expect(canDeleteMetricEntry(entry({ origin: 'body_measurements', source: 'manual', enteredBy: 'client' }), 'client')).toBe(false);
  });
});

describe('a day both the iPhone and Android give (steps and sleep)', () => {
  const day = (metricKey: MetricEntry['metricKey'], source: MetricEntry['source'], value: number, at: string) =>
    entry({ metricKey, source, value, measuredAt: at });
  const shown = (entries: MetricEntry[], key: MetricEntry['metricKey']) => metricDailyEntries(entries, key).map((e) => e.value);

  it.each(['steps_count', 'sleep_hours'] as const)('shows the higher %s, whichever arrived last', (key) => {
    const high = day(key, 'apple_health', 9, '2026-11-01T08:00:00Z');
    const low = day(key, 'health_connect', 7, '2026-11-01T20:00:00Z');
    expect(shown([high, low], key)).toEqual([9]);
    expect(shown([low, high], key)).toEqual([9]);
  });

  it('keeps each side to its latest value first: a corrected lower total replaces the earlier one', () => {
    const entries = [
      day('steps_count', 'apple_health', 12000, '2026-11-01T08:00:00Z'),
      day('steps_count', 'health_connect', 9000, '2026-11-01T09:00:00Z'),
      day('steps_count', 'apple_health', 8000, '2026-11-01T20:00:00Z'),
    ];
    expect(shown(entries, 'steps_count')).toEqual([9000]);
    expect(shown([...entries].reverse(), 'steps_count')).toEqual([9000]);
  });

  it('a typed value still beats both imports', () => {
    const entries = [
      day('steps_count', 'apple_health', 12000, '2026-11-01T08:00:00Z'),
      day('steps_count', 'manual', 500, '2026-11-01T07:00:00Z'),
      day('steps_count', 'health_connect', 9000, '2026-11-01T20:00:00Z'),
    ];
    expect(shown(entries, 'steps_count')).toEqual([500]);
  });

  it('other metrics keep the later value', () => {
    const entries = [
      day('weight_kg', 'apple_health', 82, '2026-11-01T08:00:00Z'),
      day('weight_kg', 'health_connect', 81, '2026-11-01T20:00:00Z'),
    ];
    expect(shown(entries, 'weight_kg')).toEqual([81]);
  });
});

describe('metricChartEntries (what a chart averages)', () => {
  it('gives a steps chart one value per day, the higher phone total, never the two averaged', () => {
    const got = metricChartEntries(
      [
        entry({ id: 'i', metricKey: 'steps_count', value: 9100, source: 'apple_health', measuredOn: today }),
        entry({ id: 'a', metricKey: 'steps_count', value: 4200, source: 'health_connect', measuredOn: today }),
      ],
      'steps_count',
    );
    expect(got.map((e) => e.value)).toEqual([9100]);
  });

  it('keeps every reading of a metric that is not a day total', () => {
    const got = metricChartEntries(
      [
        entry({ id: 'm', metricKey: 'weight_kg', value: 80, measuredOn: today }),
        entry({ id: 'n', metricKey: 'weight_kg', value: 81, measuredOn: today }),
        entry({ id: 'o', metricKey: 'steps_count', value: 10, measuredOn: today }),
      ],
      'weight_kg',
    );
    expect(got.map((e) => e.id)).toEqual(['m', 'n']);
  });
});
