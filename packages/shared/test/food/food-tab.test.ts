import { describe, expect, it } from 'vitest';
import { dayStrip } from '../../src/food/food';
import { dayInitial, heroLogLabel, heroMoreLinks, kcalLeftLine, mealFactsLine, planListTitle, planRowStatus, planTotalsLine, slotGroupHead, compactStripTitle, showTodayJump, stripTitle, weeksBackOf } from '../../src/food/food-tab';

// Food tab screen 1 (nutrition mockup v17, compact): the week strip, the kcal card, Next up and the Today's plan list.

describe('showTodayJump', () => {
  it('hidden on today (the strip then is the current week)', () => {
    expect(showTodayJump('2026-12-22', '2026-12-22')).toBe(false);
  });
  it('shown on an earlier day, in this week or an older one', () => {
    expect(showTodayJump('2026-12-21', '2026-12-22')).toBe(true);
    expect(showTodayJump('2026-12-01', '2026-12-22')).toBe(true);
  });
  it('shown when the picked day is ahead of today (never offered by the strip, but safe)', () => {
    expect(showTodayJump('2026-12-23', '2026-12-22')).toBe(true);
  });
});

describe('compactStripTitle', () => {
  it('shortens "Last 7 days" to "7 days" only with the Today pill showing on a narrow phone', () => {
    expect(compactStripTitle('Last 7 days', true, true)).toBe('7 days');
    expect(compactStripTitle('Last 7 days', false, true)).toBe('Last 7 days');
    expect(compactStripTitle('Last 7 days', true, false)).toBe('Last 7 days');
  });
  it('leaves a same-month range alone', () => {
    expect(compactStripTitle('9–15 Dec', true, true)).toBe('9–15 Dec');
  });
  it('tightens a range across a month or a year (no spaces round the dash, no years) only when tight', () => {
    expect(compactStripTitle('28 Dec – 3 Jan', true, true)).toBe('28 Dec–3 Jan');
    expect(compactStripTitle('28 Dec 2026 – 3 Jan 2027', true, true)).toBe('28 Dec–3 Jan');
    expect(compactStripTitle('28 Dec 2026 – 3 Jan 2027', false, true)).toBe('28 Dec 2026 – 3 Jan 2027');
    expect(compactStripTitle('28 Dec – 3 Jan', true, false)).toBe('28 Dec – 3 Jan');
  });
});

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
    // A meal swapped within the plan and logged still follows the plan (mockup v18 draws no other label).
    expect(planRowStatus({ ...base, state: 'swapped', open: false })).toEqual({ kind: 'as_planned', label: 'As planned' });
  });
  it('marks the next meal, a swapped meal, then a planned one', () => {
    expect(planRowStatus({ ...base, isNext: true })).toEqual({ kind: 'next', label: 'Next up' });
    expect(planRowStatus({ ...base, swapped: true })).toEqual({ kind: 'swapped', label: 'Swapped' });
    expect(planRowStatus({ ...base, swapped: true, isNext: true })).toEqual({ kind: 'next', label: 'Next up' });
    expect(planRowStatus(base)).toEqual({ kind: 'planned', label: 'Planned' });
  });
});

describe('heroLogLabel', () => {
  it('says Log this today and on a past day', () => {
    expect(heroLogLabel('2026-12-22', '2026-12-22')).toBe('Log this');
    expect(heroLogLabel('2026-12-21', '2026-12-22')).toBe('Log this');
  });
  it('names the day on a day that has not come', () => {
    expect(heroLogLabel('2026-12-23', '2026-12-22')).toBe('Log on Wednesday');
  });
});

describe('slotGroupHead', () => {
  const a = { kcal: 520, protein: 42, altGroup: null };
  const b = { kcal: 95, protein: 1, altGroup: null };
  it('reads a choice as "Choose one" with no total', () => {
    expect(slotGroupHead([{ ...a, altGroup: 1 }, { ...b, altGroup: 1 }])).toEqual({ choice: true, note: 'Choose one', total: null });
  });
  it('counts the items of a meal and totals them', () => {
    expect(slotGroupHead([a, b])).toEqual({ choice: false, note: '2 items', total: { kcal: '615 kcal', rest: '43 g protein' } });
  });
  it('totals kcal alone when protein is unknown', () => {
    expect(slotGroupHead([a, { ...b, protein: null }, { kcal: 1200, protein: null, altGroup: null }])).toEqual({ choice: false, note: '3 items', total: { kcal: '1,815 kcal', rest: null } });
  });
});

describe('heroMoreLinks', () => {
  it('offers View recipe then Log other for a recipe (v19 screen 1 state 11; the sheet adds Cancel)', () => {
    expect(heroMoreLinks(true)).toEqual([
      { key: 'recipe', label: 'View recipe' },
      { key: 'else', label: 'Log other' },
    ]);
  });
  it('offers only Log other for a meal that is not a recipe', () => {
    expect(heroMoreLinks(false)).toEqual([{ key: 'else', label: 'Log other' }]);
  });
});
