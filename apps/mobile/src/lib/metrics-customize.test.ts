import { describe, expect, it } from 'vitest';
import { MANUAL_METRIC_KEYS, clientMetricItems, customMetricDefinition, shownClientMetrics, type CustomMetricRecord, type MetricEntry, type MetricTileKey } from '@caltracker/shared';
import { deleteOwnMetricText, logChoices, metricRowsOf, requiredByText } from './metrics-view';

const OWN = '1c8b4d5f-2a3e-4b6c-8d9e-8f7a6b5c4d3e';
const own: CustomMetricRecord = { id: OWN, name: 'Wrist', kind: 'length', unit_label: 'cm', min: 1, max: 300, decimals: 1, archived_at: null, client_id: 'me', created_by_role: 'client' };
const units = { weight: 'kg', length: 'cm', distance: 'km' } as never;

describe('Customize on the Metrics screen and the Log a metric chips', () => {
  it('rows and chips follow the client\'s order, without hidden metrics, a required one always there', () => {
    const items = clientMetricItems(null, [own], { order: [`custom:${OWN}`, 'waist_cm'], hidden: ['weight_kg', 'vo2_max'], required: ['vo2_max'] });
    const rows = metricRowsOf(shownClientMetrics(items), [] as MetricEntry<MetricTileKey>[], '3m', units, '2026-12-05', 'Luis');
    expect(rows.map((r) => r.key)).toEqual([`custom:${OWN}`, 'waist_cm', 'body_fat_pct', 'smm_kg', 'vo2_max', 'resting_hr_bpm']);
    expect(logChoices(rows).map((c) => c.key)).toEqual(rows.map((r) => r.key));
    expect(rows[0]?.owner).toBe('you');
  });

  it('no prefs: the same rows as before (six built-ins, then the client\'s own)', () => {
    const rows = metricRowsOf(shownClientMetrics(clientMetricItems(null, [own], null)), [], '3m', units, '2026-12-05', null);
    expect(rows.map((r) => r.key)).toEqual([...MANUAL_METRIC_KEYS, customMetricDefinition(own).key]);
  });
});

describe('words', () => {
  it('says what deleting a metric does to its entries', () => {
    expect(deleteOwnMetricText('Wrist', 0)).toEqual({ title: 'Delete Wrist?', message: 'This deletes the metric. Your coach won’t see it any more.' });
    expect(deleteOwnMetricText('Wrist', 1).message).toBe('This deletes the metric and its 1 entry. Your coach won’t see them any more.');
    expect(deleteOwnMetricText('Wrist', 4).message).toContain('its 4 entries');
  });
  it('names the coach on a required metric', () => {
    expect(requiredByText('Luis')).toBe('Required by Luis');
    expect(requiredByText(null)).toBe('Required by your coach');
  });
});
