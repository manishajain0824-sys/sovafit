import { describe, expect, it } from 'vitest';
import { findBannedWord } from '../../src/food/day-feedback';
import {
  MY_PLAN_TEXT,
  futureLogReason,
  longDayLabel,
  itemFacts, mealCardText,
  planMadeForLine,
  planRunsLine,
  plannedDayLine,
  sheetDayLabel,
  stripDayNote,
} from '../../src/food/my-meal-plan';

describe('My meal plan wording (screen 2, mockup v19)', () => {
  it('names the week and the coach', () => {
    expect(planMadeForLine(2, 4, 'Maya')).toBe('Week 2 of 4 · made for you by Coach Maya');
    expect(planMadeForLine(1, 1, null)).toBe('Week 1 of 1 · made for you by your coach');
    expect(planMadeForLine(1, 1, '  ')).toBe('Week 1 of 1 · made for you by your coach');
  });

  it('writes the day heading in full and the sheet label short', () => {
    expect(longDayLabel('2026-12-22')).toBe('Tuesday 22 Dec');
    expect(longDayLabel('2026-12-27')).toBe('Sunday 27 Dec');
    expect(longDayLabel('2027-01-04')).toBe('Monday 4 Jan');
    expect(sheetDayLabel('Dinner', '2026-12-22')).toBe('Dinner · Tue 22 Dec');
  });

  it('sums the planned day as kcal and protein', () => {
    expect(plannedDayLine({ kcal: 1720.4, protein: 130.6 })).toBe('Planned 1,720 kcal · 131 g protein');
  });

  it('says when the plan runs, for a day outside it', () => {
    expect(planRunsLine('2026-12-14', '2027-01-10')).toBe('Your plan runs 14 Dec to 10 Jan.');
  });

  it('puts Today or Free under a strip day; Today wins', () => {
    expect(stripDayNote('2026-12-22', '2026-12-22', false)).toBe('Today');
    expect(stripDayNote('2026-12-22', '2026-12-22', true)).toBe('Today');
    expect(stripDayNote('2026-12-27', '2026-12-22', true)).toBe('Free');
    expect(stripDayNote('2026-12-23', '2026-12-22', false)).toBeNull();
  });

  describe('mealCardText', () => {
    const oats = { name: 'Overnight oats', kcal: 410, protein: 28 };
    it('one meal: name and kcal · protein, no chip', () => {
      expect(mealCardText([oats])).toEqual({ title: 'Overnight oats', line: '410 kcal · 28 g protein', chip: null });
    });
    it('several items ("and"): every name, summed, "N items"', () => {
      expect(mealCardText([{ name: 'Chicken rice bowl', kcal: 520, protein: 42 }, { name: 'Apple', kcal: 95, protein: 0.6 }])).toEqual({ title: 'Chicken rice bowl and Apple', line: '615 kcal · 43 g protein', chip: '2 items' });
      expect(mealCardText([oats, { name: 'Apple', kcal: 95, protein: 0 }, { name: 'Tea', kcal: 5, protein: 0 }]).title).toBe('Overnight oats, Apple and Tea');
    });
    it('"or" choices: names with or, a kcal range, "Choose one"', () => {
      expect(mealCardText([{ name: 'Salmon tray bake', kcal: 610, protein: 44, altGroup: 1 }, { name: 'Turkey chili', kcal: 590, protein: 46, altGroup: 1 }])).toEqual({ title: 'Salmon tray bake or Turkey chili', line: '590 to 610 kcal', chip: 'Choose one' });
      expect(mealCardText([{ name: 'A', kcal: 500, protein: 1, altGroup: 1 }, { name: 'B', kcal: 500, protein: 1, altGroup: 1 }]).line).toBe('500 kcal');
    });
    it('a recipe-book slot: "Pick from your recipe book" with an about budget', () => {
      expect(mealCardText([{ name: 'x', kcal: 200, protein: 15, pick: true }])).toEqual({ title: 'Pick from your recipe book', line: 'About 200 kcal · 15 g protein', chip: null });
    });
    it('nothing planned: empty text', () => {
      expect(mealCardText([])).toEqual({ title: '', line: '', chip: null });
    });
  });

  it('names the day a future meal can be logged (Fable v16: "You can log this on Wednesday.")', () => {
    expect(futureLogReason('2026-12-23')).toBe('You can log this on Wednesday.');
    expect(futureLogReason('2026-12-27')).toBe('You can log this on Sunday.');
  });

  it('uses neutral wording', () => {
    for (const t of Object.values(MY_PLAN_TEXT)) expect(findBannedWord(t)).toBeNull();
    expect(MY_PLAN_TEXT.freeDay).toBe('Nothing planned. Pick a meal you know, or log anything.');
    expect(MY_PLAN_TEXT.hint).toBe('Tap a meal to open the recipe, log it or swap it.');
  });
});

describe('itemFacts', () => {
  it('names kcal and protein, and drops protein when it is not known', () => {
    const base = { kcal: 619.6, protein: 42.2 };
    expect(itemFacts(base)).toBe('620 kcal · 42 g protein');
    expect(itemFacts({ ...base, protein: 0 })).toBe('620 kcal');
  });
});
