import { describe, expect, it } from 'vitest';
import type { CustomMetricRecord, MetricEntry, MetricTileKey } from '@caltracker/shared';
import {
  SIGNED_OUT_MIDWAY,
  appleHealthBatches,
  chunk,
  parseCachedMetrics,
  parseCachedMetricsBundle,
  sendBatches,
  serializeMetrics,
  serializeMetricsBundle,
  toCustomMetricRecord,
  toMetricLayout,
  type MetricsBundle,
} from './metrics-logic';

const NOW = new Date('2026-11-19T12:00:00Z');

const entry: MetricEntry = {
  origin: 'body_metrics', id: 'a', metricKey: 'waist_cm', value: 82, measuredOn: '2026-11-01', measuredAt: null,
  createdAt: '2026-11-01T09:00:00Z', source: 'manual', enteredBy: 'client', externalId: null,
};

describe('saved Metrics copy', () => {
  it('reads back what it saved', () => {
    expect(parseCachedMetrics(serializeMetrics([entry]))).toEqual([entry]);
  });
  it('ignores missing, broken or older copies, and entries it cannot read', () => {
    expect(parseCachedMetrics(null)).toBe(null);
    expect(parseCachedMetrics('{')).toBe(null);
    expect(parseCachedMetrics(JSON.stringify({ entries: [entry] }))).toBe(null);
    expect(parseCachedMetrics(JSON.stringify({ v: 1, entries: [entry, { ...entry, metricKey: 'steps' }, 5] }))).toEqual([entry]);
  });
});

describe('saved Metrics bundle (v2: custom metrics and layout)', () => {
  const HIPS = '22222222-2222-4222-8222-222222222222';
  const hips: CustomMetricRecord = {
    id: HIPS, name: 'Hips', kind: 'length', unit_label: 'cm', min: 1, max: 300, decimals: 1, archived_at: null,
    client_id: 'me', created_by_role: 'client', metric_group: 'body',
  };
  const customEntry: MetricEntry<MetricTileKey> = { ...entry, id: 'h', metricKey: `custom:${HIPS}`, value: 97.03 };
  const bundle: MetricsBundle = { entries: [entry, customEntry], customs: [hips], layout: { order: ['weight_kg', `custom:${HIPS}`], hidden: ['vo2_max'] }, prefs: { order: [`custom:${HIPS}`], hidden: ['smm_kg'], required: ['weight_kg'] } };

  it('a cached bundle round-trips and a malformed one reads as null', () => {
    expect(parseCachedMetricsBundle(serializeMetricsBundle(bundle))).toEqual(bundle);
    expect(parseCachedMetricsBundle(serializeMetricsBundle({ ...bundle, layout: null }))).toEqual({ ...bundle, layout: null });
    expect(parseCachedMetricsBundle(null)).toBe(null);
    expect(parseCachedMetricsBundle('{')).toBe(null);
    expect(parseCachedMetricsBundle('null')).toBe(null);
    expect(parseCachedMetricsBundle(serializeMetrics([entry]))).toBe(null);
    expect(parseCachedMetricsBundle(JSON.stringify({ v: 2, entries: [entry] }))).toBe(null);
    expect(parseCachedMetricsBundle(JSON.stringify({ v: 2, entries: 'x', customs: [], layout: null }))).toBe(null);
  });
  it('a copy saved before client prefs reads as no prefs', () => {
    const old = JSON.parse(serializeMetricsBundle(bundle)) as Record<string, unknown>;
    delete old.prefs;
    expect(parseCachedMetricsBundle(JSON.stringify(old))).toEqual({ ...bundle, prefs: null });
  });
  it('leaves out entries and metrics it cannot read, and a broken layout', () => {
    const raw = JSON.stringify({ v: 2, entries: [entry, { ...entry, metricKey: 'steps' }, 5], customs: [hips, { id: 1 }, null], layout: { order: 'x' } });
    expect(parseCachedMetricsBundle(raw)).toEqual({ entries: [entry], customs: [hips], layout: null, prefs: null });
  });
  it('the v1 copy is still read by the old reader only', () => {
    expect(parseCachedMetrics(serializeMetricsBundle(bundle))).toBe(null);
  });
});

describe('custom metric rows and the layout from the database', () => {
  it('reads a custom_metrics row, numbers from text and unknown kinds as a number', () => {
    expect(
      toCustomMetricRecord({ id: 'a', name: 'Hips', kind: 'length', unit_label: 'cm', min: '1', max: '300', decimals: 1, archived_at: null, client_id: 'me', created_by_role: 'client', metric_group: 'body' }),
    ).toEqual({ id: 'a', name: 'Hips', kind: 'length', unit_label: 'cm', min: 1, max: 300, decimals: 1, archived_at: null, client_id: 'me', created_by_role: 'client', metric_group: 'body' });
    expect(toCustomMetricRecord({ id: 'a', name: 'X', kind: 'speed', unit_label: '', min: 0, max: 1, decimals: 0, archived_at: null, client_id: null, created_by_role: 'admin' })).toMatchObject({
      kind: 'number',
      client_id: null,
      created_by_role: 'coach',
      metric_group: 'other',
    });
    expect(toCustomMetricRecord({ id: 'a', name: 'X', kind: 'number', min: 0, max: 1, metric_group: 'arms' })).toMatchObject({ metric_group: 'other' });
    expect(toCustomMetricRecord({ id: 'a', name: 'X', kind: 'number', min: 'x', max: 1 })).toBe(null);
    expect(toCustomMetricRecord(null)).toBe(null);
  });
  it('reads my_metric_layout’s answer', () => {
    expect(toMetricLayout({ order: ['weight_kg'], hidden: [] })).toEqual({ order: ['weight_kg'], hidden: [] });
    expect(toMetricLayout(null)).toBe(null);
    expect(toMetricLayout({ order: ['weight_kg'] })).toBe(null);
    expect(toMetricLayout({ order: [1], hidden: [] })).toBe(null);
  });
});

describe('appleHealthBatches', () => {
  const sample = (i: number, over = {}) => ({
    externalId: `hk-${i}`, metricKey: 'weight_kg' as const, value: 80, measuredOn: '2026-11-01', measuredAt: null, ...over,
  });
  it('sends what the database takes, in batches of 500', () => {
    const batches = appleHealthBatches(Array.from({ length: 1001 }, (_, i) => sample(i)), NOW);
    expect(batches.map((b) => b.length)).toEqual([500, 500, 1]);
    expect(batches[0][0]).toEqual({ external_id: 'hk-0', metric_key: 'weight_kg', value: 80, measured_on: '2026-11-01', measured_at: null });
  });
  it('skips samples it would refuse', () => {
    const batches = appleHealthBatches([
      sample(1, { metricKey: 'smm_kg', value: 30 }),
      sample(2, { value: 500 }),
      sample(3, { externalId: '' }),
      sample(4, { measuredOn: 'yesterday' }),
      sample(5),
      sample(6, { measuredOn: '1999-12-31' }),
      sample(7, { measuredOn: '2026-11-21' }),
      sample(8, { measuredOn: '2026-02-30' }),
      sample(9, { measuredAt: '2026-11-21T12:00:00Z' }),
      sample(10, { measuredAt: '2026-11-05T12:00:00Z' }),
    ], NOW);
    expect(batches).toEqual([[expect.objectContaining({ external_id: 'hk-5' })]]);
  });
  it('sends nothing for no samples', () => {
    expect(appleHealthBatches([], NOW)).toEqual([]);
  });
});

describe('appleHealthBatches, edge cases', () => {
  const sample = (id: string, over = {}) => ({
    externalId: id, metricKey: 'weight_kg' as const, value: 80, measuredOn: '2026-11-01', measuredAt: null, ...over,
  });
  it('keeps the later copy of a sample sent twice', () => {
    const [batch] = appleHealthBatches([sample('a', { value: 80 }), sample('b'), sample('a', { value: 81 })], NOW);
    expect(batch.map((r) => [r.external_id, r.value])).toEqual([['b', 80], ['a', 81]]);
  });
  it('takes tomorrow (UTC) but not the day after', () => {
    expect(appleHealthBatches([sample('t', { measuredOn: '2026-11-20' })], NOW)).toHaveLength(1);
  });
});

describe('chunk', () => {
  it('splits into groups of at most the size', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 100)).toEqual([]);
  });
});

describe('appleHealthBatches dates with a time-zone offset', () => {
  const s = (measuredOn: string, measuredAt: string) => ({ externalId: 'hk-z', metricKey: 'weight_kg' as const, value: 80, measuredOn, measuredAt });
  it('compares the UTC date of the time (as the database does), not the text before the T', () => {
    // 01:00 at +05:00 is 20:00 UTC the day before: 2 days from 2026-11-20, so the database would refuse it.
    expect(appleHealthBatches([s('2026-11-20', '2026-11-19T01:00:00+05:00')], NOW).flat()).toEqual([]);
    expect(appleHealthBatches([s('2026-11-18', '2026-11-19T01:00:00+05:00')], NOW).flat()).toHaveLength(1);
  });
  it('skips a time it cannot read', () => {
    expect(appleHealthBatches([s('2026-11-18', 'not a time')], NOW).flat()).toEqual([]);
  });
});

describe('sendBatches', () => {
  it('checks the account before every batch and sends the rest only while it is the same', async () => {
    const sent: number[] = [];
    let checks = 0;
    const stillOk = () => Promise.resolve(++checks <= 2);
    await expect(sendBatches([1, 2, 3], stillOk, (b) => (sent.push(b), Promise.resolve(b)))).rejects.toThrow(SIGNED_OUT_MIDWAY);
    expect(sent).toEqual([1, 2]);
    expect(checks).toBe(3);
  });
  it('adds up what each batch changed', async () => {
    expect(await sendBatches([2, 3], () => Promise.resolve(true), (b) => Promise.resolve(b))).toBe(5);
  });
});
