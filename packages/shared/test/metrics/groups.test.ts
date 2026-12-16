import { describe, expect, it } from 'vitest';
import { METRIC_KEYS, groupMetrics, metricGroupOf } from '../../src';

describe('metric groups', () => {
  it('maps every known metric id to a real group', () => {
    for (const k of METRIC_KEYS) expect(metricGroupOf(k)).not.toBe('other');
  });
  it('puts the approved metrics in their groups', () => {
    expect(['weight_kg', 'body_fat_pct', 'smm_kg', 'waist_cm'].map(metricGroupOf)).toEqual(['body', 'body', 'body', 'body']);
    expect(['vo2_max', 'steps_count'].map(metricGroupOf)).toEqual(['fitness', 'fitness']);
    expect(['resting_hr_bpm', 'sleep_hours', 'resp_rate_bpm'].map(metricGroupOf)).toEqual(['heart_sleep', 'heart_sleep', 'heart_sleep']);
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
