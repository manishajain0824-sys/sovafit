import { describe, expect, it } from 'vitest';
import {
  METRIC_GROUP_IDS,
  METRIC_GROUP_LABELS,
  METRIC_KEYS,
  customMetricGroups,
  groupMetrics,
  isMetricGroupId,
  metricGroupOf,
  toMetricGroupId,
} from '../../src';

describe('metric groups', () => {
  it('maps every known metric id to a real group', () => {
    for (const k of METRIC_KEYS) expect(metricGroupOf(k)).not.toBe('other');
  });
  it('puts the approved metrics in their groups', () => {
    expect(['weight_kg', 'body_fat_pct', 'smm_kg', 'waist_cm'].map((k) => metricGroupOf(k))).toEqual(['body', 'body', 'body', 'body']);
    expect(['vo2_max', 'steps_count'].map((k) => metricGroupOf(k))).toEqual(['fitness', 'fitness']);
    expect(['resting_hr_bpm', 'sleep_hours', 'resp_rate_bpm'].map((k) => metricGroupOf(k))).toEqual(['heart_sleep', 'heart_sleep', 'heart_sleep']);
  });
  it('sends unknown and custom ids to Other', () => {
    expect(metricGroupOf('custom:abc')).toBe('other');
    expect(metricGroupOf('mystery')).toBe('other');
    expect(metricGroupOf('constructor')).toBe('other');
  });
  it('keeps group order and item order stable, with counts and titles', () => {
    const items = [{ key: 'sleep_hours' }, { key: 'custom:x' }, { key: 'weight_kg' }, { key: 'steps_count' }, { key: 'waist_cm' }];
    const g = groupMetrics(items, (i) => i.key);
    expect(g.map((x) => [x.id, x.title, x.count])).toEqual([
      ['body', 'BODY', 2],
      ['fitness', 'FITNESS', 1],
      ['heart_sleep', 'HEART AND SLEEP', 1],
      ['other', 'OTHER', 1],
    ]);
    expect(g[0]!.items.map((i) => i.key)).toEqual(['weight_kg', 'waist_cm']);
    expect(groupMetrics(items, (i) => i.key)).toEqual(g);
  });
  it('omits empty groups, including Other', () => {
    expect(groupMetrics([{ key: 'vo2_max' }], (i) => i.key).map((x) => x.id)).toEqual(['fitness']);
    expect(groupMetrics([], (i: { key: string }) => i.key)).toEqual([]);
  });
});

describe('chosen groups for custom metrics', () => {
  const ID = '11111111-2222-4333-8444-555555555555';
  const KEY = `custom:${ID}`;
  it('reads a stored group, sending anything else to Other', () => {
    expect(['body', 'fitness', 'heart_sleep', 'other'].map(toMetricGroupId)).toEqual(['body', 'fitness', 'heart_sleep', 'other']);
    expect([null, undefined, '', 'BODY', 'constructor', 3].map(toMetricGroupId)).toEqual(['other', 'other', 'other', 'other', 'other', 'other']);
    expect(isMetricGroupId('heart_sleep')).toBe(true);
    expect(isMetricGroupId('toString')).toBe(false);
  });
  it('labels the four choices in sentence case, in group order', () => {
    expect(METRIC_GROUP_IDS.map((g) => METRIC_GROUP_LABELS[g])).toEqual(['Body', 'Fitness', 'Heart and sleep', 'Other']);
  });
  it('maps each custom metric key to its stored group', () => {
    expect(customMetricGroups([{ id: ID, metric_group: 'body' }, { id: 'x', metric_group: 'nope' }, { id: 'y' }])).toEqual({
      [KEY]: 'body',
      'custom:x': 'other',
      'custom:y': 'other',
    });
  });
  it('uses a chosen group for a custom metric, never for a built-in one', () => {
    const chosen = { [KEY]: 'body', weight_kg: 'other', steps_count: 'heart_sleep' } as const;
    expect(metricGroupOf(KEY, chosen)).toBe('body');
    expect(metricGroupOf('weight_kg', chosen)).toBe('body');
    expect(metricGroupOf('steps_count', chosen)).toBe('fitness');
    expect(metricGroupOf('custom:other-one', chosen)).toBe('other');
  });
  it('groups a custom metric under its chosen group', () => {
    const items = [{ key: KEY }, { key: 'waist_cm' }, { key: 'custom:z' }];
    const g = groupMetrics(items, (i) => i.key, { [KEY]: 'body' });
    expect(g.map((x) => [x.id, x.items.map((i) => i.key)])).toEqual([
      ['body', [KEY, 'waist_cm']],
      ['other', ['custom:z']],
    ]);
  });
});
