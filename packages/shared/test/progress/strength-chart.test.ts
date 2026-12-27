import { describe, expect, it } from 'vitest';
import type { StrengthPoint } from '../../src/awards/strength-series';
import { addDays } from '../../src/dates/dates';
import { heaviestSessions, sessionsSince } from '../../src/progress/heaviest';
import type { LoadStyle } from '../../src/progress/heaviest';
import { bestPerGroup, strengthChartView, strengthGrouping } from '../../src/progress/strength-chart';

const today = '2026-12-26'; // a Saturday
const pt = (date: string, weightKg: number, reps = 5, logId = `log-${date}`): StrengthPoint => ({
  date,
  e1rmKg: Math.round(weightKg * (1 + reps / 30) * 10) / 10,
  bestSet: { weightKg, reps },
  heaviestSet: { weightKg, reps },
  logId,
  logName: 'Lower Body',
});
const sessions = (points: StrengthPoint[], style: LoadStyle = 'weight') => heaviestSessions(points, style);
/** `n` sessions, one every `step` days, the last one `endDaysAgo` days before today. */
const every = (n: number, step: number, endDaysAgo = 0, kg = (i: number) => 60 + i) =>
  Array.from({ length: n }, (_, i) => pt(addDays(today, -endDaysAgo - (n - 1 - i) * step), kg(i)));
const dates = (list: readonly { date: string }[]) => list.map((s) => s.date);

describe('strengthGrouping: one dot per session, week, month or 3 months', () => {
  it('up to 14 sessions in the period: one dot per session, whatever the period', () => {
    const few = sessions(every(14, 20));
    expect(strengthGrouping(few, '3m', today)).toBe('session');
    expect(strengthGrouping(few, '1y', today)).toBe('session');
    expect(strengthGrouping(few, 'all', today)).toBe('session');
    expect(strengthGrouping([], 'all', today)).toBe('session');
  });

  it('more than 14: per week on 3 months, per month on 1 year', () => {
    const many = sessions(every(15, 2));
    expect(strengthGrouping(many, '3m', today)).toBe('week');
    expect(strengthGrouping(many, '1y', today)).toBe('month');
  });

  it('"All" goes by its length, from the first session to today', () => {
    // 15 sessions in the last month: 5 weeks.
    expect(strengthGrouping(sessions(every(15, 2)), 'all', today)).toBe('week');
    // The first session on the Monday 13 weeks before this week's Monday: 14 weeks with this one.
    const monday = '2026-12-21';
    const w14 = sessions([pt(addDays(monday, -13 * 7), 50), ...every(15, 2)]);
    expect(strengthGrouping(w14, 'all', today)).toBe('week');
    // One day earlier is a 15th week: per month.
    const w15 = sessions([pt(addDays(monday, -13 * 7 - 1), 50), ...every(15, 2)]);
    expect(strengthGrouping(w15, 'all', today)).toBe('month');
    // January 2025 to December 2026 is 24 months; December 2024 makes 25.
    expect(strengthGrouping(sessions([pt('2025-01-31', 50), ...every(15, 2)]), 'all', today)).toBe('month');
    expect(strengthGrouping(sessions([pt('2024-12-31', 50), ...every(15, 2)]), 'all', today)).toBe('quarter');
  });
});

describe('bestPerGroup: the best session of each week, month or 3 months', () => {
  it('per session keeps every session, two on one day too', () => {
    const all = sessions([pt('2026-12-01', 60), pt('2026-12-01', 62.5, 5, 'second'), pt('2026-12-03', 60)]);
    expect(bestPerGroup(all, 'session', 'weight')).toEqual(all);
  });

  it('per week: the heaviest of each Monday-to-Sunday week, oldest first; a week without a session has no dot', () => {
    const all = sessions([
      pt('2026-11-30', 80), // Mon
      pt('2026-12-06', 85), // Sun, same week
      pt('2026-12-07', 70), // Mon, next week
      // nothing in the week of 14 Dec
      pt('2026-12-22', 90),
      pt('2026-12-24', 82.5),
    ]);
    const best = bestPerGroup(all, 'week', 'weight');
    expect(dates(best)).toEqual(['2026-12-06', '2026-12-07', '2026-12-22']);
    // The dot is that session itself: its own weight, reps, date and log.
    expect(best[0]).toBe(all[1]);
  });

  it('a tie on weight goes to more reps, then to the later session', () => {
    const reps = sessions([pt('2026-12-21', 100, 5), pt('2026-12-22', 100, 6), pt('2026-12-23', 97.5, 10)]);
    expect(dates(bestPerGroup(reps, 'week', 'weight'))).toEqual(['2026-12-22']);
    const same = sessions([pt('2026-12-21', 100, 5), pt('2026-12-22', 100, 5), pt('2026-12-23', 100, 4)]);
    expect(dates(bestPerGroup(same, 'week', 'weight'))).toEqual(['2026-12-22']);
  });

  it('an assisted lift: the least help is the best', () => {
    const all = sessions([pt('2026-12-21', 25, 8), pt('2026-12-22', 15, 8), pt('2026-12-23', 20, 8)], 'assisted');
    expect(dates(bestPerGroup(all, 'week', 'assisted'))).toEqual(['2026-12-22']);
  });

  it('per month and per 3 months (Jan to Mar, Apr to Jun, ...), years kept apart', () => {
    const all = sessions([
      pt('2025-12-30', 60),
      pt('2026-01-02', 62.5),
      pt('2026-01-28', 65),
      pt('2026-03-31', 64),
      pt('2026-04-01', 61),
      pt('2026-12-01', 70),
    ]);
    expect(dates(bestPerGroup(all, 'month', 'weight'))).toEqual(['2025-12-30', '2026-01-28', '2026-03-31', '2026-04-01', '2026-12-01']);
    expect(dates(bestPerGroup(all, 'quarter', 'weight'))).toEqual(['2025-12-30', '2026-01-28', '2026-04-01', '2026-12-01']);
  });
});

describe('strengthChartView: what the coach chart draws', () => {
  const view = (points: StrengthPoint[], range: '3m' | '1y' | 'all', style: LoadStyle = 'weight', name = 'Barbell Squat') => {
    const all = sessions(points, style);
    const days = range === '3m' ? 91 : range === '1y' ? 365 : null;
    return strengthChartView({ name, all, inRange: sessionsSince(all, days, today), range, days, units: 'kg', style, today });
  };

  it('a few sessions: one dot each, with the bubble words and the day', () => {
    const v = view([pt('2026-11-26', 25, 8), pt('2026-12-14', 15, 8), pt('2026-12-21', 20, 8)], 'all', 'assisted', 'Assisted Pull-Up');
    expect(v.grouping).toBe('session');
    expect(v.heading).toBe('Least help per session');
    expect(v.title).toBe('Assisted Pull-Up, least help per session');
    expect(v.dots.map((d) => [d.value, d.when])).toEqual([
      ['25 kg × 8', 'Thu 26 Nov'],
      ['15 kg × 8', 'Mon 14 Dec'],
      ['20 kg × 8', 'Mon 21 Dec'],
    ]);
    expect(v.dots[2]!.label).toBe('20 kg × 8, Mon 21 Dec');
    // No estimate for a bodyweight lift: no dashed line.
    expect(v.hasE1rm).toBe(false);
    expect(v.dots.every((d) => d.e1rmKg === null)).toBe(true);
    // "All" starts at the first session and ends today.
    expect([v.from, v.to]).toEqual(['2026-11-26', today]);
    // A month: its first and last day under the chart.
    expect(v.ticks).toEqual([
      { date: '2026-11-26', label: '26 Nov', at: 0 },
      { date: today, label: '26 Dec', at: 1 },
    ]);
    // Ungrouped: every dot at its real day (30 days from the first session to today).
    expect(v.dots.map((d) => d.at)).toEqual([0, 18 / 30, 25 / 30]);
  });

  it('many sessions on 3 months: the best of each week, and the dashed line from those same sessions', () => {
    // Two sessions a week for 13 weeks: Tuesday heavy, Thursday lighter.
    const points = Array.from({ length: 13 }, (_, w) => {
      const tue = addDays('2026-12-22', -(12 - w) * 7);
      return [pt(tue, 90 + w, 5), pt(addDays(tue, 2), 80 + w, 12)];
    }).flat();
    const v = view(points, '3m');
    expect(v.grouping).toBe('week');
    expect(v.heading).toBe('Heaviest per week');
    expect(v.dots).toHaveLength(13);
    expect(v.dots.at(-1)).toMatchObject({ date: '2026-12-22', kg: 102, value: '102 kg × 5', when: 'Tue 22 Dec', e1rmKg: 119 });
    expect(v.hasE1rm).toBe(true);
    expect(v.title).toBe('Barbell Squat, heaviest weight per week and estimated 1-rep max');
    expect([v.from, v.to]).toEqual(['2026-09-29', today]);
    // Two months or more: a date in the middle too.
    expect(v.ticks.map((t) => t.label)).toEqual(['29 Sep', '12 Nov', '26 Dec']);
    expect(v.summary).toBe(
      'Barbell Squat, heaviest weight per week: 13 weeks, from 90 kg on 29 Sep to 102 kg on 22 Dec. Heaviest 102 kg on 22 Dec. The dashed line is the estimated 1-rep max, best 119 kg on 22 Dec.',
    );
  });

  it('grouped dots sit in equal slots, one per week, each in the middle of its slot; a week without a session keeps its empty slot', () => {
    // 16 sessions: two a week for 7 weeks, none in the week of 14 Dec, then Sun 20 Dec... and Thu 24 Dec.
    const points = [
      ...Array.from({ length: 7 }, (_, w) => [pt(addDays('2026-10-27', w * 7), 80 + w), pt(addDays('2026-10-29', w * 7), 70 + w)]).flat(),
      pt('2026-12-22', 95),
      pt('2026-12-24', 90),
    ];
    const v = view(points, '3m');
    expect(v.grouping).toBe('week');
    // Weeks of 26 Oct to 21 Dec: 9 slots; the week of 14 Dec has no dot.
    expect(v.from).toBe('2026-10-27');
    expect(v.dots).toHaveLength(8);
    const slot = (i: number) => (i + 0.5) / 9;
    expect(v.dots.map((d) => d.at)).toEqual([0, 1, 2, 3, 4, 5, 6, 8].map(slot));
    // Even steps between neighbours, never two dots on top of each other.
    const steps = v.dots.slice(1).map((d, i) => d.at - v.dots[i]!.at);
    expect(Math.min(...steps)).toBeCloseTo(1 / 9);
    // The bubble keeps the session's real day.
    expect(v.dots.at(-1)).toMatchObject({ date: '2026-12-22', when: 'Tue 22 Dec' });
    // The dates below sit under the first, the middle and the last slot.
    expect(v.ticks.map((t) => [t.label, t.at])).toEqual([['27 Oct', slot(0)], ['26 Nov', slot(4)], ['26 Dec', slot(8)]]);
  });

  it('per month and per 3 months use equal slots too; one slot only is one date in the middle', () => {
    const year = view(every(52, 7), '1y'); // weekly, 4 Jan 2026 to today
    expect(year.grouping).toBe('month');
    expect(year.dots.map((d) => d.at)).toEqual(Array.from({ length: 12 }, (_, i) => (i + 0.5) / 12));
    expect(year.ticks.map((t) => [t.label, t.at])).toEqual([['Jan', 0.5 / 12], ['Jul', 6.5 / 12], ['Dec', 11.5 / 12]]);
    const long = view(every(120, 7), 'all'); // back to 14 Sep 2024: 10 quarters
    expect(long.grouping).toBe('quarter');
    expect(long.dots.map((d) => d.at)).toEqual(Array.from({ length: 10 }, (_, i) => (i + 0.5) / 10));
    // 15 sessions in one week on "All": one slot, one dot and one date in the middle.
    const oneWeek = view(Array.from({ length: 15 }, (_, i) => pt('2026-12-22', 60 + i, 5, `log-${i}`)), 'all');
    expect(oneWeek.grouping).toBe('week');
    expect(oneWeek.dots.map((d) => d.at)).toEqual([0.5]);
    expect(oneWeek.ticks.map((t) => t.at)).toEqual([0.5]);
  });

  it('the period starts at the chosen window, or at the very first session when that is later', () => {
    const old = [pt('2025-06-01', 50), ...every(3, 7)];
    expect(view(old, '3m').from).toBe(addDays(today, -91));
    expect(view(old, '1y').from).toBe(addDays(today, -365));
    expect(view(old, 'all').from).toBe('2025-06-01');
  });

  it('1 year with many sessions: per month; "All" over years: per 3 months; a day in another year shows the year', () => {
    const points = every(120, 7); // 120 weeks back, into 2024
    const y = view(points, '1y');
    expect(y.grouping).toBe('month');
    expect(y.heading).toBe('Heaviest per month');
    expect(y.dots[0]!.when).toMatch(/ 2025$/);
    // A long period names months, with the year when it is not this year.
    expect(y.ticks.map((t) => t.label)).toEqual(['Dec 2025', 'Jun', 'Dec']);
    const a = view(points, 'all');
    expect(a.grouping).toBe('quarter');
    expect(a.heading).toBe('Heaviest per 3 months');
    expect(a.dots[0]!.when).toMatch(/ 2024$/);
    expect(a.summary).toContain('3-month periods');
  });

  it('added weight keeps its plus sign; one session and no session', () => {
    const one = view([pt('2026-12-20', 5, 6)], 'all', 'added', 'Weighted Pull-Up');
    expect(one.dots.map((d) => d.value)).toEqual(['+5 kg × 6']);
    expect(one.ticks.map((t) => t.label)).toEqual(['20 Dec', '26 Dec']);
    const todayOnly = view([pt(today, 5, 6)], 'all', 'added', 'Weighted Pull-Up');
    expect(todayOnly.ticks).toEqual([{ date: today, label: '26 Dec', at: 0.5 }]);
    expect(todayOnly.dots.map((d) => d.at)).toEqual([0.5]);
    expect(one.summary).toBe('Weighted Pull-Up, heaviest weight per session: 1 session, +5 kg on 20 Dec.');
    // One session draws one dot: no dashed line, so no key and no "estimated 1-rep max" in the chart's name.
    const oneSquat = view([pt('2026-12-20', 120, 3)], 'all');
    expect(oneSquat.hasE1rm).toBe(false);
    expect(oneSquat.title).toBe('Barbell Squat, heaviest weight per session');
    expect(view([pt('2026-12-13', 115, 3), pt('2026-12-20', 120, 3)], 'all').hasE1rm).toBe(true);
    const none = view([pt('2025-01-05', 60)], '3m');
    expect(none.dots).toEqual([]);
    expect(none.summary).toBe('Barbell Squat: no workouts in this range.');
  });

  it('weights in pounds', () => {
    const all = sessions([pt('2026-12-20', 100, 5)]);
    const v = strengthChartView({ name: 'Barbell Squat', all, inRange: all, range: 'all', days: null, units: 'lb', style: 'weight', today });
    expect(v.dots[0]!.value).toBe('220 lb × 5');
  });
});
