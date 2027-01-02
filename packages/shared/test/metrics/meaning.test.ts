import { describe, expect, it } from 'vitest';
import { METRIC_CATALOGUE } from '../../src/metrics/catalogue';
import {
  TYPICAL_RANGE_KEYS,
  hasTypicalRange,
  metricTrendLine,
  typicalRange,
  typicalRangeLines,
} from '../../src/metrics/meaning';
import type { MetricEntry } from '../../src/metrics/summary';
import { addDays } from '../../src/dates/dates';

const today = '2026-12-08';
const day = (d: string) => `D${d}`;
let n = 0;
const e = (metricKey: string, measuredOn: string, value: number): MetricEntry<string> => ({
  origin: 'body_metrics',
  id: `id-${++n}`,
  metricKey,
  value,
  measuredOn,
  measuredAt: null,
  createdAt: `${measuredOn}T09:00:00Z`,
  source: 'apple_health',
  enteredBy: 'client',
  externalId: null,
});
/** One value a day for `count` days ending `endAgo` days before today. */
const run = (key: string, endAgo: number, count: number, value: (i: number) => number) =>
  Array.from({ length: count }, (_, i) => e(key, addDays(today, -(endAgo + i)), value(i)));

describe('metricTrendLine', () => {
  it('compares the 7-day average with the 7 days before, in the viewer’s units', () => {
    const entries = [...run('hrv_ms', 0, 7, () => 47), ...run('hrv_ms', 7, 7, () => 44)];
    expect(metricTrendLine(entries, METRIC_CATALOGUE.hrv_ms, 'kg', today, day, 12)).toBe('7-day average 47 ms, up 3 ms on the 7 days before.');
  });
  it('groups thousands and leaves out today’s running total of a daily total', () => {
    const entries = [e('steps_count', today, 1200), ...run('steps_count', 1, 7, () => 9052), ...run('steps_count', 8, 7, () => 8412)];
    expect(metricTrendLine(entries, METRIC_CATALOGUE.steps_count, 'kg', today, day, 12)).toBe(
      '7-day average 9,052 steps, up 640 steps on the 7 days before.',
    );
  });
  it('says down, and about the same when the change rounds away', () => {
    const down = [...run('resting_hr_bpm', 0, 5, () => 58), ...run('resting_hr_bpm', 7, 5, () => 61)];
    expect(metricTrendLine(down, METRIC_CATALOGUE.resting_hr_bpm, 'kg', today, day, 12)).toBe('7-day average 58 bpm, down 3 bpm on the 7 days before.');
    const same = [...run('resting_hr_bpm', 0, 5, () => 58.2), ...run('resting_hr_bpm', 7, 5, () => 58)];
    expect(metricTrendLine(same, METRIC_CATALOGUE.resting_hr_bpm, 'kg', today, day, 12)).toBe('7-day average 58 bpm, about the same as the 7 days before.');
  });
  it('gives the average alone when the period before is too thin', () => {
    expect(metricTrendLine(run('hrv_ms', 0, 4, () => 50), METRIC_CATALOGUE.hrv_ms, 'kg', today, day, 12)).toBe('7-day average 50 ms.');
  });
  it('falls back to 30 days for weekly weigh-ins, converted to pounds', () => {
    const entries = [0, 7, 14, 21, 30, 37, 44, 51].map((ago, i) => e('weight_kg', addDays(today, -ago), i < 4 ? 70 : 71));
    expect(metricTrendLine(entries, METRIC_CATALOGUE.weight_kg, 'kg', today, day, 12)).toBe('30-day average 70.0 kg, down 1.0 kg on the 30 days before.');
    expect(metricTrendLine(entries, METRIC_CATALOGUE.weight_kg, 'lb', today, day, 12)).toBe('30-day average 154.3 lb, down 2.2 lb on the 30 days before.');
  });
  it('compares the last two entries when they are far apart', () => {
    const entries = [e('body_fat_pct', '2026-10-01', 24.1), e('body_fat_pct', '2026-11-20', 23.4)];
    expect(metricTrendLine(entries, METRIC_CATALOGUE.body_fat_pct, 'kg', today, day, 12)).toBe('Latest 23.4%, down 0.7% since your entry on D2026-10-01.');
  });
  it('says one entry so far, and nothing with no complete values', () => {
    expect(metricTrendLine([e('waist_cm', '2026-12-01', 80)], METRIC_CATALOGUE.waist_cm, 'kg', today, day, 12)).toBe(
      'One entry so far, 80.0 cm. Your trend shows once there are more.',
    );
    expect(metricTrendLine([e('steps_count', today, 3000)], METRIC_CATALOGUE.steps_count, 'kg', today, day, 12)).toBeNull();
    expect(metricTrendLine([], METRIC_CATALOGUE.hrv_ms, 'kg', today, day, 12)).toBeNull();
  });
});

describe('typical ranges', () => {
  it('only for resting heart rate, VO2 max and body fat', () => {
    expect([...TYPICAL_RANGE_KEYS].sort()).toEqual(['body_fat_pct', 'resting_hr_bpm', 'vo2_max']);
    for (const k of ['hrv_ms', 'sleep_hours', 'steps_count', 'weight_kg', 'waist_cm', 'resp_rate_bpm', 'lean_mass_kg', 'smm_kg']) {
      expect(hasTypicalRange(k)).toBe(false);
    }
  });
  it('gives both sexes when sex is not known, one when it is', () => {
    const r = typicalRange('resting_hr_bpm', 38);
    expect(r?.band).toBe('20–39');
    expect(r?.rows).toEqual([
      { sex: 'female', low: 66, high: 82 },
      { sex: 'male', low: 61, high: 76 },
    ]);
    expect(r?.source).toBe('CDC, 2011. Watches often read lower.');
    expect(typicalRange('vo2_max', 45, 'female')?.rows).toEqual([{ sex: 'female', low: 22.1, high: 32.4 }]);
  });
  it('picks bands by age at the edges, and none outside the source', () => {
    expect(typicalRange('vo2_max', 29)?.band).toBe('20–29');
    expect(typicalRange('vo2_max', 30)?.band).toBe('30–39');
    expect(typicalRange('vo2_max', 19)).toBeNull();
    expect(typicalRange('vo2_max', 80)).toBeNull();
    expect(typicalRange('body_fat_pct', 18)?.band).toBe('18–19');
    expect(typicalRange('resting_hr_bpm', 91)?.band).toBe('80+');
  });
  it('words the lines as typical, never healthy, with units', () => {
    expect(typicalRangeLines('resting_hr_bpm', METRIC_CATALOGUE.resting_hr_bpm, 38).lines).toEqual([
      'Half of women aged 20–39: 66–82 bpm',
      'Half of men aged 20–39: 61–76 bpm',
    ]);
    expect(typicalRangeLines('body_fat_pct', METRIC_CATALOGUE.body_fat_pct, 50).lines[0]).toBe('Half of women aged 40–59: 36.4–45.1%');
    expect(typicalRangeLines('vo2_max', METRIC_CATALOGUE.vo2_max, 33).lines[1]).toBe('Half of men aged 30–39: 35.9–49.2 mL/kg/min');
    expect(typicalRangeLines('vo2_max', METRIC_CATALOGUE.vo2_max, 85).lines[0]).toMatch(/no figures for your age/);
    for (const k of TYPICAL_RANGE_KEYS) {
      const { lines, source } = typicalRangeLines(k, METRIC_CATALOGUE[k], 40);
      expect([...lines, source].join(' ')).not.toMatch(/healthy|normal|diagnos/i);
    }
  });
});

describe('typical range sources', () => {
  it('are one short line each', () => {
    expect(typicalRange('vo2_max', 33)?.source).toBe('Mayo Clinic Proceedings, 2015. Watch estimates can differ.');
    expect(typicalRange('body_fat_pct', 33)?.source).toBe('CDC, 2010. Scales and InBody can differ.');
  });
});

describe('typical range for a known sex', () => {
  it('shows only that line', () => {
    expect(typicalRangeLines('resting_hr_bpm', METRIC_CATALOGUE.resting_hr_bpm, 38, 'male').lines).toEqual([
      'Half of men aged 20–39: 61–76 bpm',
    ]);
    expect(typicalRangeLines('body_fat_pct', METRIC_CATALOGUE.body_fat_pct, 38, 'female').lines).toEqual([
      'Half of women aged 20–39: 32.5–42.9%',
    ]);
  });
});

describe('sleep in the trend', () => {
  const nights = [e('sleep_hours', today, 8), ...run('sleep_hours', 1, 6, () => 7), ...run('sleep_hours', 7, 7, () => 7)];
  it('counts last night once the night is over', () => {
    // Today (last night, 8 h) plus 6 nights of 7 h: 7.14 h, against 7 h.
    expect(metricTrendLine(nights, METRIC_CATALOGUE.sleep_hours, 'kg', today, day, 10)).toBe('7-day average 7.1 h, up 0.1 h on the 7 days before.');
  });
  it('leaves it out early in the morning, when the night may still be going on', () => {
    expect(metricTrendLine(nights, METRIC_CATALOGUE.sleep_hours, 'kg', today, day, 6)).toBe('7-day average 7.0 h, about the same as the 7 days before.');
  });
  it('steps always leave today out', () => {
    const steps = [e('steps_count', today, 30000), ...run('steps_count', 1, 7, () => 5000)];
    expect(metricTrendLine(steps, METRIC_CATALOGUE.steps_count, 'kg', today, day, 23)).toBe('7-day average 5,000 steps.');
  });
});
