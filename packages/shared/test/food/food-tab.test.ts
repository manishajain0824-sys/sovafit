import { describe, expect, it } from 'vitest';
import { dayStrip } from '../../src/food/food';
import { dayInitial, kcalLeftLine, mealFactsLine, planListTitle, planRowStatus, planTotalsLine, stripTitle, weeksBackOf } from '../../src/food/food-tab';

// Food tab screen 1 (nutrition mockup v17, compact): the week strip, the kcal card, Next up and the Today's plan list.

describe('stripTitle', () => {
  it('reads "Last 7 days" on the week ending today', () => {
    expect(stripTitle(dayStrip('2026-12-22', new Set()), 0)).toBe('Last 7 days');
  });
  it('names the dates of an earlier week, across a month and a year', () => {
    expect(stripTitle(dayStrip('2026-12-22', new Set(), 1), 1)).toBe('9–15 Dec');
    expect(stripTitle(dayStrip('2026-12-08', new Set(), 1), 1)).toBe('25 Nov – 1 Dec');
    expect(stripTitle(dayStrip('2027-01-09', new Set(), 1), 1)).toBe('27 Dec 2026 – 2 Jan 2027');
  });
  it('is empty with no days', () => {
    expect(stripTitle([], 0)).toBe('');
  });
});

describe('weeksBackOf', () => {
  it('is the strip page that shows a day', () => {
    expect(weeksBackOf('2026-12-22', '2026-12-22')).toBe(0);
    expect(weeksBackOf('2026-12-16', '2026-12-22')).toBe(0);
    expect(weeksBackOf('2026-12-15', '2026-12-22')).toBe(1);
    expect(weeksBackOf('2026-12-01', '2026-12-22')).toBe(3);
  });
  it('never goes forward of today', () => {
    expect(weeksBackOf('2026-12-30', '2026-12-22')).toBe(0);
  });
});

describe('dayInitial', () => {
  it('is the first letter of the weekday', () => {
    expect(dayStrip('2026-12-22', new Set()).map(dayInitial).join(' ')).toBe('W T F S S M T');
  });
});

describe('kcalLeftLine', () => {
  it('says what is left of the target', () => {
    expect(kcalLeftLine(410, 1800)).toEqual({ headline: '1,390', caption: 'kcal left of 1,800' });
    expect(kcalLeftLine(0, 1800)).toEqual({ headline: '1,800', caption: 'kcal left of 1,800' });
  });
  it('says how far above the target, never in a scolding way', () => {
    expect(kcalLeftLine(1950.4, 1800)).toEqual({ headline: '150', caption: 'kcal above 1,800' });
  });
  it('shows what was eaten with no target', () => {
    expect(kcalLeftLine(1234.6, null)).toEqual({ headline: '1,235', caption: 'kcal eaten' });
  });
});

describe('mealFactsLine', () => {
  it('joins kcal, protein and minutes', () => {
    expect(mealFactsLine(520, 42, 15)).toBe('520 kcal · 42 g protein · 15 min');
  });
  it('leaves out what is unknown', () => {
    expect(mealFactsLine(610.4, 44.2)).toBe('610 kcal · 44 g protein');
    expect(mealFactsLine(1180, null, null)).toBe('1,180 kcal');
    expect(mealFactsLine(180, 0, 0)).toBe('180 kcal');
  });
});

describe('planTotalsLine', () => {
  it('reads planned and eaten', () => {
    expect(planTotalsLine(1720, 410)).toBe('Planned 1,720 kcal · Eaten 410 kcal');
    expect(planTotalsLine(1720, null)).toBe('Planned 1,720 kcal · Eaten 0 kcal');
    expect(planTotalsLine(null, null)).toBe('Planned – kcal · Eaten 0 kcal');
  });
});

describe('planListTitle', () => {
  it("is Today's plan today, else the day's name", () => {
    expect(planListTitle('2026-12-22', '2026-12-22')).toBe('Today’s plan');
    expect(planListTitle('2026-12-23', '2026-12-22')).toBe('Plan · Wed 23 Dec');
    expect(planListTitle('2026-12-21', '2026-12-22')).toBe('Plan · Mon 21 Dec');
  });
});

describe('planRowStatus', () => {
  const base = { state: 'not_logged' as const, open: true, swapped: false, isNext: false };
  it('marks a logged meal as planned or something else', () => {
    expect(planRowStatus({ ...base, state: 'as_planned', open: false })).toEqual({ kind: 'as_planned', label: 'As planned' });
    expect(planRowStatus({ ...base, state: 'other', open: false })).toEqual({ kind: 'other', label: 'Something else' });
    expect(planRowStatus({ ...base, state: 'swapped', open: false })).toEqual({ kind: 'other', label: 'Swapped within plan' });
  });
  it('marks the next meal, a swapped meal, then a planned one', () => {
    expect(planRowStatus({ ...base, isNext: true })).toEqual({ kind: 'next', label: 'Next up' });
    expect(planRowStatus({ ...base, swapped: true })).toEqual({ kind: 'swapped', label: 'Swapped' });
    expect(planRowStatus({ ...base, swapped: true, isNext: true })).toEqual({ kind: 'next', label: 'Next up' });
    expect(planRowStatus(base)).toEqual({ kind: 'planned', label: 'Planned' });
  });
});
