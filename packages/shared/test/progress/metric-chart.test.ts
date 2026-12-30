import { formatShortDate } from '../../src/body/series';
import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/dates/dates';
import { metricAxisNumber, metricChartView, type MetricReading } from '../../src/progress/metric-chart';

const TODAY = '2026-12-30';
const r = (date: string, value: number, note = `note ${date}`): MetricReading => ({ date, value, note });
const view = (readings: MetricReading[], range: '3m' | '1y' | 'all', extra: { compact?: boolean; days?: number | null } = {}) =>
  metricChartView({ readings, range, days: range === 'all' ? null : range === '1y' ? 365 : 91, today: TODAY, format: (v) => `${v.toFixed(1)} lb`, ...extra });
/** A reading a day for `n` days, the last today. */
const daily = (n: number) => Array.from({ length: n }, (_, i) => r(addDays(TODAY, i - n + 1), 100 + i));

describe('metricChartView', () => {
  it('shows one dot per day when there are 14 days or fewer, whatever the order given', () => {
    const v = view([r(TODAY, 149, 'Today · InBody scan'), r('2026-09-02', 144.5), r('2026-11-04', 146.8)], 'all');
    expect(v.grouping).toBe('each');
    expect(v.heading).toBe('Each reading');
    expect(v.dots.map((d) => d.value)).toEqual([144.5, 146.8, 149]);
    expect(v.dots[2]).toMatchObject({ valueText: '149.0 lb', when: 'Today · InBody scan', label: '149.0 lb, Today · InBody scan' });
    expect(v.dots[0]!.at).toBe(0);
    expect(v.dots[2]!.at).toBe(1);
    expect(v.gaps).toEqual([]);
    expect(v.ticks.map((t) => t.label)).toEqual(['2 Sep', '30 Dec']);
  });

  it("averages a day's several readings", () => {
    const v = view([r('2026-07-27', 100), r('2026-07-27', 101), r('2026-07-27', 105)], 'all');
    expect(v.dots).toHaveLength(1);
    expect(v.dots[0]).toMatchObject({ value: 102, when: '27 Jul · average of 3' });
  });

  it('keeps each reading at exactly 14 days and groups at 15', () => {
    expect(view(daily(14), '3m').grouping).toBe('each');
    expect(view(daily(15), '3m').grouping).toBe('week');
  });

  it('averages per week on 3 months, with the week named and three dates', () => {
    const v = view(daily(30), '3m');
    expect(v.heading).toBe('Average per week');
    // 23 to 29 Nov (Mon to Sun) would be outside; the week of 14 to 20 Dec holds 7 readings.
    const week = v.dots.find((d) => d.when.startsWith('14 to 20 Dec'))!;
    expect(week.when).toBe('14 to 20 Dec · average of 7');
    expect(week.count).toBe(7);
    expect(v.ticks.map((t) => t.at)).toEqual([0, 0.5, 1]);
  });

  it('names a week that crosses months by both months', () => {
    const v = view(daily(40), '3m');
    expect(v.dots.map((d) => d.when)).toContain('30 Nov to 6 Dec · average of 7');
  });

  it('averages per month on a year, with a tick for every month and a dotted gap over 2+ empty months', () => {
    const jan = Array.from({ length: 15 }, (_, i) => r(addDays('2026-01-05', i), 141));
    const v = view([...jan, r('2026-03-10', 144), r('2026-07-02', 135), r('2026-12-05', 146), r('2026-12-20', 148)], '1y');
    expect(v.heading).toBe('Average per month');
    expect(v.dots.map((d) => d.value)).toEqual([141, 144, 135, 147]);
    expect(v.dots[0]!.when).toBe('Jan · average of 15');
    // A lone reading says its own day and source.
    expect(v.dots[1]!.when).toBe('note 2026-03-10');
    expect(v.dots[3]!.when).toBe('Dec · average of 2');
    // Jan to Mar skips one month (solid line); Mar to Jul and Jul to Dec skip more (dotted).
    expect(v.gaps).toEqual([1, 2]);
    expect(v.months).toBe(true);
    expect(v.ticks.map((t) => t.label)).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(v.dots[0]!.at).toBeCloseTo(0.5 / 12);
    expect(v.dots[3]!.at).toBeCloseTo(11.5 / 12);
  });

  it('groups "All" by 3 months beyond 24 months, naming the year when it is not this one', () => {
    const old = Array.from({ length: 15 }, (_, i) => r(addDays('2023-02-01', i), 150));
    const v = view([...old, r(TODAY, 140)], 'all');
    expect(v.grouping).toBe('quarter');
    expect(v.heading).toBe('Average per 3 months');
    expect(v.dots[0]!.when).toBe('Jan to Mar 2023 · average of 15');
    expect(v.gaps).toEqual([0]);
  });

  it('keeps only the period and starts no earlier than the first reading', () => {
    const v = view([r('2025-01-01', 1), r('2026-12-01', 2), r(TODAY, 3)], '3m');
    expect(v.dots.map((d) => d.value)).toEqual([2, 3]);
    expect(v.from).toBe('2026-09-30');
    expect(view([r('2026-12-01', 2), r(TODAY, 3)], '1y').from).toBe('2026-12-01');
  });

  it('the small chart writes first, middle and last date and says Today', () => {
    const v = view([r('2026-12-02', 167), r('2026-12-16', 165), r(TODAY, 164)], '3m', { days: 28, compact: true });
    expect(v.ticks.map((t) => t.label)).toEqual(['2 Dec', '16 Dec', 'Today']);
  });

  it('one reading is one dot in the middle; none is empty', () => {
    const one = view([r(TODAY, 3)], 'all');
    expect(one.dots).toHaveLength(1);
    expect(one.dots[0]!.at).toBe(0.5);
    expect(one.ticks).toHaveLength(1);
    expect(view([], 'all').dots).toEqual([]);
  });

  it('says when an averaged dot was as its whole period, and a single reading as its day', () => {
    const many = Array.from({ length: 15 }, (_, i) => r(addDays('2026-07-01', i), 150));
    const v = view([...many, r(TODAY, 140)], '1y');
    expect(v.dots.map((d) => d.said)).toEqual(['for Jul', `on ${formatShortDate(TODAY, TODAY)}`]);
    const sameDay = view([r('2026-12-01', 1), r('2026-12-01', 3)], '3m');
    expect(sameDay.dots[0]!.said).toBe(`on ${formatShortDate('2026-12-01', TODAY)}`);
  });
});

describe('metricAxisNumber', () => {
  it('keeps thousands grid labels apart (up to 3 decimals)', () => {
    expect([8000, 8025, 8050, 8100].map(metricAxisNumber)).toEqual(['8k', '8.025k', '8.05k', '8.1k']);
    expect(metricAxisNumber(150)).toBe('150');
    expect(metricAxisNumber(-1250)).toBe('-1.25k');
  });
});

