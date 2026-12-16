import { describe, expect, it } from 'vitest';
import { MANUAL_METRIC_KEYS, METRIC_KEYS } from '../../src/metrics/catalogue';
import type { CustomMetricRecord } from '../../src/metrics/catalogue';
import {
  clientMetricItems,
  clientPrefsOf,
  moveClientMetric,
  moveClientMetricTo,
  requirableMetrics,
  setClientMetricShown,
  shownClientMetrics,
  toClientMetricPrefs,
  toggleRequired,
  withoutClientMetric,
} from '../../src/metrics/client-prefs';

const ME = '9f0e1d2c-3b4a-4596-8877-665544332211';
const OTHER = '8e9d0c1b-2a3f-4485-9766-554433221100';
const HIP = '0b7a3c4e-1f2d-4a5b-9c8d-7e6f5a4b3c2d';
const OWN = '1c8b4d5f-2a3e-4b6c-8d9e-8f7a6b5c4d3e';
const HIDDEN_BY_COACH = '2d9c5e6a-3b4f-4c7d-9eaf-9a8b7c6d5e4f';
const FOR_OTHER = '3eaf6f7b-4c5a-4d8e-8fb0-ab9c8d7e6f5a';
const custom = (id: string, name: string, scope: Partial<CustomMetricRecord> = {}): CustomMetricRecord => ({
  id, name, kind: 'number', unit_label: 'cm', min: 1, max: 100, decimals: 1, archived_at: null, client_id: null, created_by_role: 'coach', ...scope,
});
const customs = [
  custom(HIP, 'Hip'),
  custom(OWN, 'Wrist', { client_id: ME, created_by_role: 'client' }),
  custom(HIDDEN_BY_COACH, 'Neck'),
];
const layout = { order: [...METRIC_KEYS, `custom:${HIP}`], hidden: [] };
const keys = (xs: { def: { key: string } }[]) => xs.map((x) => x.def.key);

describe('clientMetricItems', () => {
  it('no prefs: the six built-ins, the coach-shown customs, then the client\'s own; nothing required', () => {
    const items = clientMetricItems(layout, customs, null);
    expect(keys(items)).toEqual([...METRIC_KEYS, `custom:${HIP}`, `custom:${OWN}`]);
    expect(items.every((i) => i.shown && !i.required)).toBe(true);
    expect(items.find((i) => i.def.key === `custom:${OWN}`)?.own).toBe(true);
  });

  it('follows the client\'s order and hides; unknown keys are skipped and the rest follow', () => {
    const items = clientMetricItems(layout, customs, { order: [`custom:${OWN}`, 'steps', 'waist_cm'], hidden: ['vo2_max'], required: [] });
    expect(keys(items).slice(0, 3)).toEqual([`custom:${OWN}`, 'waist_cm', 'weight_kg']);
    expect(shownClientMetrics(items).map((d) => d.key)).not.toContain('vo2_max');
  });

  it('a required metric always shows, even when hidden, and a required coach metric the layout leaves out is added', () => {
    const items = clientMetricItems(layout, customs, { order: [], hidden: ['vo2_max'], required: ['vo2_max', `custom:${HIDDEN_BY_COACH}`] });
    expect(items.find((i) => i.def.key === 'vo2_max')).toMatchObject({ shown: true, required: true });
    expect(items.find((i) => i.def.key === `custom:${HIDDEN_BY_COACH}`)).toMatchObject({ shown: true, required: true });
  });

  it('never marks a client\'s own metric required', () => {
    const items = clientMetricItems(layout, customs, { order: [], hidden: [], required: [`custom:${OWN}`] });
    expect(items.find((i) => i.def.key === `custom:${OWN}`)?.required).toBe(false);
  });

  it('a required archived metric is left out', () => {
    const archived = [custom(HIDDEN_BY_COACH, 'Neck', { archived_at: '2026-12-01T00:00:00Z' })];
    expect(keys(clientMetricItems(null, archived, { order: [], hidden: [], required: [`custom:${HIDDEN_BY_COACH}`] }))).toEqual([...METRIC_KEYS]);
  });
});

describe('editing the items', () => {
  const items = clientMetricItems(layout, customs, { order: [], hidden: [], required: ['weight_kg'] });

  it('moves up and down, and stays put at the ends', () => {
    expect(keys(moveClientMetric(items, 'body_fat_pct', -1)).slice(0, 2)).toEqual(['body_fat_pct', 'weight_kg']);
    expect(keys(moveClientMetric(items, 'weight_kg', -1))).toEqual(keys(items));
    expect(keys(moveClientMetric(items, `custom:${OWN}`, 1))).toEqual(keys(items));
  });

  it('drag to reorder: moves one item to a place, the others keep their order', () => {
    const k = keys(items);
    expect(keys(moveClientMetricTo(items, k[0]!, 2))).toEqual([k[1], k[2], k[0], ...k.slice(3)]);
    expect(keys(moveClientMetricTo(items, k[3]!, 0))).toEqual([k[3], k[0], k[1], k[2], ...k.slice(4)]);
    // Past either end: clamped to it.
    expect(keys(moveClientMetricTo(items, k[1]!, 99)).at(-1)).toBe(k[1]);
    expect(keys(moveClientMetricTo(items, k[1]!, -5))[0]).toBe(k[1]);
    // Same place, or an unknown key: nothing changes.
    expect(keys(moveClientMetricTo(items, k[1]!, 1))).toEqual(k);
    expect(keys(moveClientMetricTo(items, 'nope', 0))).toEqual(k);
  });

  it('hides a metric but never a required one', () => {
    expect(setClientMetricShown(items, 'smm_kg', false).find((i) => i.def.key === 'smm_kg')?.shown).toBe(false);
    expect(setClientMetricShown(items, 'weight_kg', false).find((i) => i.def.key === 'weight_kg')?.shown).toBe(true);
  });

  it('saves every key in order and the hidden ones', () => {
    const next = setClientMetricShown(moveClientMetric(items, 'smm_kg', -1), 'smm_kg', false);
    expect(clientPrefsOf(next)).toEqual({ order: keys(next), hidden: ['smm_kg'] });
    expect(keys(next)[1]).toBe('smm_kg');
  });

  it('drops a deleted metric', () => {
    expect(keys(withoutClientMetric(items, `custom:${OWN}`))).not.toContain(`custom:${OWN}`);
  });
});

describe('toClientMetricPrefs', () => {
  it('reads a table row and the save answer, dropping keys it does not know', () => {
    expect(toClientMetricPrefs({ tile_order: ['weight_kg', 'steps'], hidden: [], required: ['vo2_max'] })).toEqual({ order: ['weight_kg'], hidden: [], required: ['vo2_max'] });
    expect(toClientMetricPrefs({ order: ['waist_cm'], hidden: ['smm_kg'], required: null })).toEqual({ order: ['waist_cm'], hidden: ['smm_kg'], required: [] });
    expect(toClientMetricPrefs(null)).toBeNull();
  });
});

describe('requirableMetrics and toggleRequired', () => {
  const all = [...customs, custom(FOR_OTHER, 'Shin', { client_id: OTHER }), custom(OWN, 'Archived', { archived_at: '2026-12-01T00:00:00Z' })];

  it('lists the built-ins and the coach\'s active metrics for this client, never the client\'s own', () => {
    expect(requirableMetrics(all, ME).map((d) => d.key)).toEqual([...MANUAL_METRIC_KEYS, `custom:${HIP}`, `custom:${HIDDEN_BY_COACH}`]);
  });

  it('keeps the list order and drops keys no longer listed', () => {
    const list = requirableMetrics(all, ME);
    expect(toggleRequired(['waist_cm', 'gone'], 'weight_kg', true, list)).toEqual(['weight_kg', 'waist_cm']);
    expect(toggleRequired(['weight_kg', 'waist_cm'], 'weight_kg', false, list)).toEqual(['waist_cm']);
  });
});
