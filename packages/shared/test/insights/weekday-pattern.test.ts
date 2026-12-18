import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/dates/dates';
import { weekdayPattern, weekdayPatterns, type PatternDay } from '../../src/insights/weekday-pattern';

// 2026-12-19 is a Saturday (6). The 8 Saturdays before it, oldest first, end on 2026-12-12.
const TODAY = '2026-12-19';
const sats = Array.from({ length: 8 }, (_, i) => addDays(TODAY, -7 * (8 - i)));

type Meals = PatternDay['meals'];
const L: Meals = ['Breakfast', 'Dinner']; // breakfast logged
const N: Meals = ['Dinner']; // observed, no breakfast

// 56 days before today: Saturdays follow `satMeals` (undefined = no record), every other day uses `other`.
function build(satMeals: (Meals | undefined)[], other: Meals = L): PatternDay[] {
  const out: PatternDay[] = [];
  for (let i = 56; i >= 1; i--) {
    const date = addDays(TODAY, -i);
    const k = sats.indexOf(date);
    if (k < 0) out.push({ date, meals: other });
    else {
      const m = satMeals[k];
      if (m) out.push({ date, meals: m });
    }
  }
  return out;
}
const run = (days: PatternDay[]) => weekdayPattern(days, 'Breakfast', 6, TODAY);

describe('weekdayPattern', () => {
  it('generates the 8 same-weekday dates before today, oldest first', () => {
    const r = weekdayPattern([], 'Breakfast', 6, TODAY);
    expect(r.weeks.map((w) => w.date)).toEqual(sats);
    expect(r.from).toBe(sats[0]);
    expect(r.to).toBe('2026-12-12');
  });
  it('no data: nothing triggers', () => {
    const r = weekdayPattern([], 'Breakfast', 6, TODAY);
    expect(r.weeks.every((w) => w.state === 'no_data')).toBe(true);
    expect(r).toMatchObject({ triggered: false, observed: 0, sufficiency: 'not_enough', relevance: null, share: 0 });
  });
  it('tells logged, not_logged, no_data and not_on_plan apart', () => {
    const r = weekdayPattern(build([L, N, undefined, [], L, N, L, N]), 'Breakfast', 6, TODAY, { notOnPlanDates: [sats[7] as string] });
    expect(r.weeks.map((w) => w.state)).toEqual(['logged', 'not_logged', 'no_data', 'no_data', 'logged', 'not_logged', 'logged', 'not_on_plan']);
    expect(r.observed).toBe(5);
    expect(r.notLogged).toBe(2);
  });
  it('fires at exactly 5 observed, 4 not logged (share 0.8)', () => {
    const r = run(build([N, N, N, N, L, undefined, undefined, undefined]));
    expect(r).toMatchObject({ observed: 5, notLogged: 4, triggered: true, sufficiency: 'limited' });
    expect(r.share).toBeCloseTo(0.8);
  });
  it('does not fire at 4 observed, 3 not logged', () => {
    expect(run(build([N, N, N, L, undefined, undefined, undefined, undefined]))).toMatchObject({ observed: 4, notLogged: 3, triggered: false });
  });
  it('share boundary: 0.6 and above fires, below does not', () => {
    expect(run(build([N, N, N, N, N, L, L, L])).triggered).toBe(true); // 5/8 = 0.625
    expect(run(build([N, N, N, N, L, L, L, undefined])).triggered).toBe(false); // 4/7 = 0.571
    expect(run(build([N, N, N, N, L, L, L, L])).triggered).toBe(false); // 4/8 = 0.5
    expect(run(build([N, N, N, N, L, L, undefined, undefined])).triggered).toBe(true); // 4/6
    expect(run(build([N, N, N, L, L, undefined, undefined, undefined])).triggered).toBe(false); // 3/5 = 0.6 but only 3 not logged
  });
  it('other-days rule: slot must be logged on at least 60% of the other observed days', () => {
    const ok = run(build([N, N, N, N, N, N, L, L]));
    expect(ok.otherDaysRate).toBe(1);
    expect(ok.triggered).toBe(true);
    const general = run(build([N, N, N, N, N, N, L, L], N));
    expect(general.otherDaysRate).toBe(0);
    expect(general.triggered).toBe(false);
    // just over 60% still fires: 56 days, 8 Saturdays, 48 other; 29 of 48 = 0.604
    const days = build([N, N, N, N, N, N, L, L]);
    let n = 0;
    const edge = days.map((d) => (sats.includes(d.date) ? d : { ...d, meals: n++ < 19 ? N : L }));
    expect(weekdayPattern(edge, 'Breakfast', 6, TODAY).triggered).toBe(true);
    let m = 0;
    const below = days.map((d) => (sats.includes(d.date) ? d : { ...d, meals: m++ < 20 ? N : L }));
    expect(weekdayPattern(below, 'Breakfast', 6, TODAY).triggered).toBe(false); // 28 of 48 = 0.583
    // exactly 0.6: 5 other observed days, 3 with breakfast
    const sat = (k: number) => ({ date: sats[k]!, meals: k < 6 ? N : L });
    const few: PatternDay[] = [...sats.keys()].map(sat);
    [L, L, L, N, N].forEach((meals, i) => few.push({ date: addDays(TODAY, -1 - i), meals }));
    const exact = weekdayPattern(few, 'Breakfast', 6, TODAY);
    expect(exact.otherDaysRate).toBe(0.6);
    expect(exact.triggered).toBe(true);
  });
  it('no other observed days: rate is null and it never triggers', () => {
    const only = build([N, N, N, N, N, L, L, L]).filter((d) => sats.includes(d.date));
    const r = run(only);
    expect(r.otherDaysRate).toBeNull();
    expect(r.triggered).toBe(false);
  });
  it('sufficiency: 6 or more enough, 5 limited, under 5 not enough', () => {
    expect(run(build([N, N, N, N, L, L, undefined, undefined])).sufficiency).toBe('enough');
    expect(run(build([N, N, N, N, L, undefined, undefined, undefined])).sufficiency).toBe('limited');
    expect(run(build([N, N, N, L, undefined, undefined, undefined, undefined])).sufficiency).toBe('not_enough');
  });
  it('relevance: high at 6+ not logged or when the last 3 are all not logged, else medium, null if not triggered', () => {
    expect(run(build([N, N, N, N, N, N, L, L])).relevance).toBe('high');
    expect(run(build([N, N, undefined, undefined, L, N, N, N])).relevance).toBe('high');
    expect(run(build([N, N, N, N, L, L, N, L])).relevance).toBe('medium');
    expect(run(build([L, L, L, L, L, L, L, L])).relevance).toBeNull();
  });
  it('periodKey names slot and weekday; strip is always 8 long; a snack-only day is observed', () => {
    const r = run(build([['Snack'], N, N, N, N, L, L, L]));
    expect(r.periodKey).toBe('meal:Breakfast:6');
    expect(r.weeks).toHaveLength(8);
    expect(r.weeks[0]?.state).toBe('not_logged');
  });
});

describe('weekdayPatterns', () => {
  it('returns only triggered patterns, most not-logged first', () => {
    const all: Meals = ['Breakfast', 'Lunch', 'Dinner'];
    const days: PatternDay[] = [];
    for (let i = 56; i >= 1; i--) {
      const date = addDays(TODAY, -i);
      const k = sats.indexOf(date);
      if (k < 0) days.push({ date, meals: all });
      else days.push({ date, meals: k < 5 ? ['Dinner'] : k === 5 ? ['Lunch', 'Dinner'] : all });
    }
    const r = weekdayPatterns(days, TODAY);
    expect(r.map((p) => p.periodKey)).toEqual(['meal:Breakfast:6', 'meal:Lunch:6']);
    expect(r[0]?.notLogged).toBe(6);
    expect(r[1]?.notLogged).toBe(5);
  });
  it('returns an empty list with no data', () => {
    expect(weekdayPatterns([], TODAY)).toEqual([]);
  });
});
