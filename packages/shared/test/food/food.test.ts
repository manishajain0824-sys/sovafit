import { describe, expect, it } from 'vitest';
import {
  fitLabel,
  LABEL_KEYS,
  LABEL_UNITS,
  MACRO_KEYS,
  labelProblems,
  scaleLabel,
  scaleMacros,
  typedLabel,
  labelNaturalSugar,
  parseLabelInput,
  MEAL_NAME_MAX,
  MEAL_NOTE_MAX,
  dailyTotals,
  dayStrip,
  kcalCard,
  foodDayLabel,
  formatMacro,
  formatMealTime,
  hasAnyMacro,
  hasAnyTarget,
  kcalFromMacros,
  kcalHint,
  macroProgress,
  mealPhotoPaths,
  mealProblems,
  mealMacroLine,
  mealReference,
  mealsByDay,
  parseMacroInput,
  targetGap,
  todayFoodSummary,
  weekDays,
  type MealMacros,
} from '../../src/food/food';

const none: MealMacros = { calories: null, protein: null, carbs: null, fat: null };

describe('kcalFromMacros', () => {
  it('uses 4 kcal per gram of protein and carbs and 9 per gram of fat', () => {
    expect(kcalFromMacros({ ...none, protein: 30, carbs: 50, fat: 20 })).toBe(500);
  });
  it('counts only the macros that are filled', () => {
    expect(kcalFromMacros({ ...none, protein: 25 })).toBe(100);
  });
  it('is null when no gram macro is filled (calories alone do not count)', () => {
    expect(kcalFromMacros(none)).toBeNull();
    expect(kcalFromMacros({ ...none, calories: 400 })).toBeNull();
  });
  it('rounds to a whole number', () => {
    expect(kcalFromMacros({ ...none, fat: 10.5 })).toBe(95);
  });
});

describe('kcalHint', () => {
  it('suggests calories from macros when calories are blank', () => {
    expect(kcalHint({ ...none, protein: 30, carbs: 50, fat: 20 })).toBe('≈ 500 kcal from macros');
  });
  it('says nothing when calories are filled or no macros are', () => {
    expect(kcalHint({ ...none, calories: 450, protein: 30 })).toBeNull();
    expect(kcalHint(none)).toBeNull();
  });
  it('groups thousands', () => {
    expect(kcalHint({ ...none, fat: 200 })).toBe('≈ 1,800 kcal from macros');
  });
});

describe('parseMacroInput', () => {
  it('reads the iPad keyboard comma: "1,200" kcal is 1200, not 1 (PR #211)', () => {
    expect(parseMacroInput('calories', '1,200')).toEqual({ value: 1200 });
    expect(parseMacroInput('protein', '12,5')).toEqual({ value: 12.5 });
    expect(parseMacroInput('calories', '1,234,5')).toEqual({ error: 'Enter calories as a number.' });
    expect(parseMacroInput('calories', '1e3')).toEqual({ error: 'Enter calories as a number.' });
  });
  it('reads blank as no value', () => {
    expect(parseMacroInput('protein', '  ')).toEqual({ value: null });
  });
  it('reads numbers, a comma decimal and rounds grams to one decimal and calories to whole', () => {
    expect(parseMacroInput('protein', '32.46')).toEqual({ value: 32.5 });
    expect(parseMacroInput('fat', '12,5')).toEqual({ value: 12.5 });
    expect(parseMacroInput('calories', '512.6')).toEqual({ value: 513 });
  });
  it('refuses text, negatives and values over the limit', () => {
    expect(parseMacroInput('carbs', 'lots')).toEqual({ error: 'Enter carbs as a number of grams.' });
    expect(parseMacroInput('carbs', '-1')).toEqual({ error: 'Enter carbs as a number of grams.' });
    expect(parseMacroInput('carbs', '1000.1')).toEqual({ error: 'Carbs can be at most 1,000 g.' });
    expect(parseMacroInput('calories', '10001')).toEqual({ error: 'Calories can be at most 10,000 kcal.' });
    expect(parseMacroInput('calories', 'abc')).toEqual({ error: 'Enter calories as a number.' });
  });
  it('accepts the limits themselves and zero', () => {
    expect(parseMacroInput('protein', '1000')).toEqual({ value: 1000 });
    expect(parseMacroInput('calories', '0')).toEqual({ value: 0 });
  });
});

describe('hasAnyMacro / hasAnyTarget', () => {
  it('is true when any of the four is a number', () => {
    expect(hasAnyMacro(none)).toBe(false);
    expect(hasAnyMacro({ ...none, fat: 0 })).toBe(true);
    expect(hasAnyTarget(null)).toBe(false);
    expect(hasAnyTarget(none)).toBe(false);
    expect(hasAnyTarget({ ...none, calories: 2000 })).toBe(true);
  });
});

describe('dailyTotals', () => {
  it('adds each macro across meals, and notes which macros were logged at all', () => {
    const t = dailyTotals([
      { ...none, calories: 500, protein: 30.2 },
      { ...none, protein: 20.1, fat: 10 },
      none,
    ]);
    expect(t.calories).toBe(500);
    expect(t.protein).toBe(50.3);
    expect(t.carbs).toBe(0);
    expect(t.fat).toBe(10);
    expect(t.logged).toEqual({ calories: true, protein: true, carbs: false, fat: true });
    expect(t.mealCount).toBe(3);
  });
  it('is all zeros for no meals', () => {
    const t = dailyTotals([]);
    expect(MACRO_KEYS.map((k) => t[k])).toEqual([0, 0, 0, 0]);
    expect(t.mealCount).toBe(0);
  });
});

describe('macroProgress', () => {
  it('gives the share of the target, capped at 1 for the bar, and what is left', () => {
    expect(macroProgress(1500, 2000)).toEqual({ total: 1500, target: 2000, fraction: 0.75, over: false, remaining: 500 });
  });
  it('marks going over, with nothing remaining', () => {
    expect(macroProgress(2200, 2000)).toEqual({ total: 2200, target: 2000, fraction: 1, over: true, remaining: 0 });
  });
  it('has no fraction without a target (or a zero target)', () => {
    expect(macroProgress(80, null)).toEqual({ total: 80, target: null, fraction: null, over: false, remaining: null });
    expect(macroProgress(80, 0)).toEqual({ total: 80, target: 0, fraction: null, over: true, remaining: 0 });
  });
});

describe('targetGap', () => {
  it('says what is left before the target', () => {
    expect(targetGap('calories', 1240, 2100)).toBe('860 left');
    expect(targetGap('protein', 85, 150.5)).toBe('65.5 g left');
  });
  it('says how far over the target it went', () => {
    expect(targetGap('calories', 2240, 2100)).toBe('140 over');
    expect(targetGap('fat', 80, 70)).toBe('10 g over');
  });
  it('says on target when it is exactly reached', () => {
    expect(targetGap('calories', 2100, 2100)).toBe('on target');
  });
  it('is nothing without a target', () => {
    expect(targetGap('calories', 1240, null)).toBeNull();
    expect(targetGap('calories', 1240, 0)).toBeNull();
  });
});

describe('formatMacro', () => {
  it('shows calories whole with grouping, grams to at most one decimal', () => {
    expect(formatMacro('calories', 1850.4)).toBe('1,850 kcal');
    expect(formatMacro('protein', 120)).toBe('120 g');
    expect(formatMacro('fat', 12.25)).toBe('12.3 g');
    expect(formatMacro('carbs', 1234.5)).toBe('1,234.5 g');
  });
});

describe('mealProblems', () => {
  const ok = { macros: { ...none, protein: 20 }, hasPhoto: false, name: '', note: '' };
  it('accepts a photo alone, macros alone, or both', () => {
    expect(mealProblems(ok)).toEqual([]);
    expect(mealProblems({ ...ok, macros: none, hasPhoto: true })).toEqual([]);
    expect(mealProblems({ ...ok, hasPhoto: true })).toEqual([]);
  });
  it('needs a photo or at least one macro (a note alone is not a meal)', () => {
    expect(mealProblems({ ...ok, macros: none, note: 'ate stuff' })).toEqual(['Add a photo or at least one of calories, protein, carbs or fat.']);
  });
  it('limits the name and note', () => {
    expect(mealProblems({ ...ok, name: 'x'.repeat(MEAL_NAME_MAX + 1) })).toEqual([`Keep the name to ${MEAL_NAME_MAX} characters.`]);
    expect(mealProblems({ ...ok, note: 'x'.repeat(MEAL_NOTE_MAX + 1) })).toEqual([`Keep the note to ${MEAL_NOTE_MAX} characters.`]);
  });
});

describe('mealPhotoPaths', () => {
  it('puts the photo in the client folder of the workspace, named by the meal and the photo', () => {
    expect(mealPhotoPaths('ws', 'me', 'meal', 'p1', 'webp')).toEqual({ path: 'ws/me/meal-p1.webp', thumbPath: 'ws/me/meal-p1-thumb.webp' });
    expect(mealPhotoPaths('ws', 'me', 'meal', 'p1', 'jpg').thumbPath).toBe('ws/me/meal-p1-thumb.jpg');
  });
  it('gives a replacement photo different files from the one it replaces', () => {
    expect(mealPhotoPaths('ws', 'me', 'meal', 'p2', 'webp').path).not.toBe(mealPhotoPaths('ws', 'me', 'meal', 'p1', 'webp').path);
  });
});

describe('foodDayLabel', () => {
  it('names today and yesterday, otherwise weekday, day and month', () => {
    expect(foodDayLabel('2026-11-07', '2026-11-07')).toBe('Today');
    expect(foodDayLabel('2026-11-06', '2026-11-07')).toBe('Yesterday');
    expect(foodDayLabel('2026-11-03', '2026-11-07')).toBe('Tue 3 Nov');
    expect(foodDayLabel('2025-12-31', '2026-11-07')).toBe('Wed 31 Dec 2025');
  });
});

describe('weekDays', () => {
  it('lists Monday to Sunday of the week holding the day', () => {
    expect(weekDays('2026-11-07')).toEqual([
      '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08',
    ]);
  });
});

describe('mealsByDay', () => {
  it('groups meals by their day, earliest first within a day, and leaves empty days empty', () => {
    const a = { id: 'a', eatenOn: '2026-11-03', eatenAt: '2026-11-03T19:00:00Z' };
    const b = { id: 'b', eatenOn: '2026-11-03', eatenAt: '2026-11-03T08:00:00Z' };
    const c = { id: 'c', eatenOn: '2026-11-05', eatenAt: '2026-11-05T12:00:00Z' };
    const out = mealsByDay([a, c, b], ['2026-11-03', '2026-11-04', '2026-11-05']);
    expect(out['2026-11-03']!.map((m) => m.id)).toEqual(['b', 'a']);
    expect(out['2026-11-04']).toEqual([]);
    expect(out['2026-11-05']!.map((m) => m.id)).toEqual(['c']);
  });
  it('ignores meals outside the days', () => {
    const out = mealsByDay([{ id: 'x', eatenOn: '2026-10-01', eatenAt: '2026-10-01T12:00:00Z' }], ['2026-11-03']);
    expect(out).toEqual({ '2026-11-03': [] });
  });
});

describe('formatMealTime', () => {
  it('shows a 12-hour time in the given time zone', () => {
    expect(formatMealTime('2026-11-05T08:10:00Z', 'UTC')).toBe('8:10 am');
    expect(formatMealTime('2026-11-05T00:05:00Z', 'UTC')).toBe('12:05 am');
    expect(formatMealTime('2026-11-05T13:30:00Z', 'UTC')).toBe('1:30 pm');
    expect(formatMealTime('2026-11-05T12:00:00Z', 'Pacific/Auckland')).toBe('1:00 am');
  });
});

describe('mealReference', () => {
  it('pre-fills a message about a named meal', () => {
    expect(mealReference({ name: 'Lunch', eatenOn: '2026-11-03', eatenAt: '2026-11-03T12:15:00Z' }, '2026-11-07', 'UTC')).toBe(
      'About your Lunch on Tue 3 Nov (12:15 pm): ',
    );
  });
  it('says "meal" when it has no name, and uses Today', () => {
    expect(mealReference({ name: null, eatenOn: '2026-11-07', eatenAt: '2026-11-07T19:00:00Z' }, '2026-11-07', 'UTC')).toBe(
      'About your meal today (7:00 pm): ',
    );
  });
});

describe('todayFoodSummary', () => {
  const totals = (calories: number, protein: number) => ({ ...dailyTotals([]), calories, protein });
  it('shows kcal and protein against their targets', () => {
    expect(todayFoodSummary(totals(650, 42), { ...none, calories: 2000, protein: 150 })).toEqual({
      calories: '650 of 2,000 kcal',
      protein: '42 of 150 g protein',
    });
  });
  it('shows plain totals where there is no target', () => {
    expect(todayFoodSummary(totals(650, 42), { ...none, calories: 2000 })).toEqual({ calories: '650 of 2,000 kcal', protein: '42 g protein' });
  });
  it('is null with no targets and nothing logged', () => {
    expect(todayFoodSummary(totals(0, 0), null)).toBeNull();
    expect(todayFoodSummary(totals(0, 0), none)).toBeNull();
  });
  it('shows today’s food even before targets are set', () => {
    expect(todayFoodSummary({ ...totals(300, 0), mealCount: 1 }, null)).toEqual({ calories: '300 kcal', protein: '0 g protein' });
  });
});

describe('mealMacroLine', () => {
  it('lists only the entered macros, calories first', () => {
    expect(mealMacroLine({ calories: 650, protein: 42, carbs: null, fat: 12.5 })).toBe('650 kcal · P 42 g · F 12.5 g');
    expect(mealMacroLine({ calories: null, protein: null, carbs: 80, fat: null })).toBe('C 80 g');
    expect(mealMacroLine({ calories: null, protein: null, carbs: null, fat: null })).toBe('');
  });
});

describe('kcalCard', () => {
  const totals = (calories: number, protein = 96, carbs = 120, fat = 40) => ({
    ...dailyTotals([{ calories, protein, carbs, fat }]),
  });
  const targets = { calories: 2100, protein: 170, carbs: 220, fat: 70 };

  it('says what is left today', () => {
    const c = kcalCard(totals(1240), targets, '2026-11-09', '2026-11-09');
    expect([c.headline, c.caption, c.hasTargets]).toEqual(['860', 'kcal left today', true]);
    expect(c.bars[0]).toMatchObject({ key: 'protein', text: '96 / 170 g · 74 left', eaten: '96', target: '170' });
    expect(c.bars[0]?.fraction).toBeCloseTo(0.565, 3);
    expect(c.bars.map((b) => b.key)).toEqual(['protein', 'carbs', 'fat']);
  });
  it('says how far over', () => {
    const c = kcalCard(totals(2220, 180), targets, '2026-11-09', '2026-11-09');
    expect([c.headline, c.caption]).toEqual(['120', 'kcal above target today']);
    expect(c.bars[0]).toMatchObject({ text: '180 / 170 g · 10 above', fraction: 1 });
  });
  it('names an earlier day', () => {
    expect(kcalCard(totals(1240), targets, '2026-11-03', '2026-11-09').caption).toBe('kcal left on Tue 3 Nov');
    expect(kcalCard(totals(1240), null, '2026-11-03', '2026-11-09').caption).toBe('kcal on Tue 3 Nov');
  });
  it('shows plain totals with no targets', () => {
    const c = kcalCard(totals(1240), null, '2026-11-09', '2026-11-09');
    expect([c.headline, c.caption, c.hasTargets]).toEqual(['1,240', 'kcal today', false]);
    expect(c.bars[0]).toEqual({ key: 'protein', text: '96 g', eaten: '96', target: null, fraction: null });
  });
  it('shows calories as a total without a calorie target', () => {
    const c = kcalCard(totals(1240), { calories: null, protein: 170, carbs: null, fat: null }, '2026-11-09', '2026-11-09');
    expect([c.headline, c.caption, c.hasTargets]).toEqual(['1,240', 'kcal today', true]);
    expect(c.bars[0]?.text).toBe('96 / 170 g · 74 left');
    expect(c.bars[1]).toEqual({ key: 'carbs', text: '120 g', eaten: '120', target: null, fraction: null });
  });
});

describe('dayStrip', () => {
  it('shows the seven days ending today', () => {
    const s = dayStrip('2026-11-09', new Set(['2026-11-03', '2026-11-08']));
    expect(s).toHaveLength(7);
    expect(s[0]).toEqual({ day: '2026-11-03', dow: 'Tue', num: 3, hasMeals: true, isToday: false });
    expect(s[5]?.hasMeals).toBe(true);
    expect(s[4]?.hasMeals).toBe(false);
    expect(s[6]).toEqual({ day: '2026-11-09', dow: 'Mon', num: 9, hasMeals: false, isToday: true });
  });
  it('crosses month and year boundaries', () => {
    expect(dayStrip('2026-03-02', new Set()).map((d) => d.day)).toEqual([
      '2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02',
    ]);
    expect(dayStrip('2027-01-02', new Set()).map((d) => d.num)).toEqual([27, 28, 29, 30, 31, 1, 2]);
  });
  it('pages back whole weeks, never forward past today', () => {
    const s = dayStrip('2026-11-09', new Set(), 1);
    expect(s[0]?.day).toBe('2026-10-27');
    expect(s[6]).toMatchObject({ day: '2026-11-02', isToday: false });
    expect(dayStrip('2026-11-09', new Set(), -3)[6]?.day).toBe('2026-11-09');
  });
});

describe('isEmptyMeal (MJ 19 Dec; Manager: no foods, no numbers, no name, no note, no photo)', () => {
  const none = { calories: null, protein: null, carbs: null, fat: null };
  const zero = { calories: 0, protein: 0, carbs: null, fat: 0 };
  const bare = { foodCount: 0, hasPhoto: false, name: null, note: '' };
  it('a meal with nothing in it is empty', async () => {
    const { isEmptyMeal } = await import('../../src/food/food');
    expect(isEmptyMeal({ ...bare, macros: none })).toBe(true);
    expect(isEmptyMeal({ ...bare, macros: zero, name: '  ', note: ' ' })).toBe(true);
  });
  it('foods, a photo, any number, a name or a note make it a real meal', async () => {
    const { isEmptyMeal } = await import('../../src/food/food');
    expect(isEmptyMeal({ ...bare, macros: zero, foodCount: 1 })).toBe(false);
    expect(isEmptyMeal({ ...bare, macros: none, hasPhoto: true })).toBe(false);
    expect(isEmptyMeal({ ...bare, macros: { ...none, calories: 120 } })).toBe(false);
    expect(isEmptyMeal({ ...bare, macros: none, name: 'Lunch' })).toBe(false);
    expect(isEmptyMeal({ ...bare, macros: none, note: 'ate out' })).toBe(false);
  });
});

describe('label fields (Type calories, "More from the label")', () => {
  it('has the five fields in the drawn order, with their units', () => {
    expect(LABEL_KEYS).toEqual(['sugar', 'addedSugar', 'fiber', 'satFat', 'sodium']);
    expect(LABEL_UNITS).toEqual({ sugar: 'g', addedSugar: 'g', fiber: 'g', satFat: 'g', sodium: 'mg' });
  });
  it('reads blank as nothing and a number to one decimal (sodium whole mg)', () => {
    expect(parseLabelInput('fiber', '')).toEqual({ value: null });
    expect(parseLabelInput('fiber', ' 3.46 ')).toEqual({ value: 3.5 });
    expect(parseLabelInput('sodium', '480.6')).toEqual({ value: 481 });
  });
  it('refuses text and numbers over the limit, naming the field', () => {
    expect(parseLabelInput('sugar', 'abc')).toEqual({ error: 'Enter total sugars as a number of grams.' });
    expect(parseLabelInput('sodium', 'x')).toEqual({ error: 'Enter sodium as a number of mg.' });
    expect(parseLabelInput('satFat', '1001')).toEqual({ error: 'Saturated fat can be at most 1,000 g.' });
    expect(parseLabelInput('sodium', '100001')).toEqual({ error: 'Sodium can be at most 100,000 mg.' });
  });
  it('refuses added sugars above total sugars when both are given', () => {
    const blank = { carbs: null, fat: null };
    expect(labelProblems({ sugar: 5, addedSugar: 6 }, blank)).toEqual(['Added sugars cannot be more than total sugars.']);
    expect(labelProblems({ sugar: 18, addedSugar: 6 }, blank)).toEqual([]);
    expect(labelProblems({ addedSugar: 6 }, blank)).toEqual([]);
  });
  it('refuses a part above its whole, only when both numbers are typed (same words as Create a food)', () => {
    expect(labelProblems({ satFat: 9 }, { carbs: null, fat: 8 })).toEqual(['Saturated fat cannot be more than total fat.']);
    expect(labelProblems({ satFat: 8 }, { carbs: null, fat: 8 })).toEqual([]);
    expect(labelProblems({ satFat: 1 }, { carbs: null, fat: 0 })).toEqual(['Saturated fat cannot be more than total fat.']);
    expect(labelProblems({ sugar: 21 }, { carbs: 20, fat: null })).toEqual(['Total sugars cannot be more than carbs.']);
    expect(labelProblems({ sugar: 20 }, { carbs: 20, fat: null })).toEqual([]);
    expect(labelProblems({ addedSugar: 21 }, { carbs: 20, fat: null })).toEqual(['Added sugars cannot be more than carbs.']);
    expect(labelProblems({ satFat: 9, sugar: 21 }, { carbs: null, fat: null })).toEqual([]);
  });
  it('shows natural sugar only when both numbers are there', () => {
    expect(labelNaturalSugar({ sugar: 18, addedSugar: 6 })).toBe(12);
    expect(labelNaturalSugar({ sugar: 18 })).toBeNull();
    expect(labelNaturalSugar({ sugar: 5, addedSugar: 6 })).toBeNull(); // never negative
    expect(labelNaturalSugar({ sugar: 6, addedSugar: 6 })).toBe(0);
    expect(labelNaturalSugar({ sugar: 5.5, addedSugar: 0.2 })).toBe(5.3);
  });
  it('scales the four numbers with the servings, keeping blanks blank and refusing more than a meal can hold', () => {
    expect(scaleMacros({ calories: 411, protein: null, carbs: 33.3, fat: 0 }, 0.5)).toEqual({ calories: 206, protein: null, carbs: 16.7, fat: 0 });
    expect(scaleMacros({ calories: 411.4, protein: 10.25, carbs: null, fat: 1 }, 1)).toEqual({ calories: 411.4, protein: 10.25, carbs: null, fat: 1 });
    expect(scaleMacros({ calories: 5000, protein: null, carbs: null, fat: null }, 2)).toMatchObject({ calories: 10000 });
    expect(scaleMacros({ calories: 5001, protein: null, carbs: null, fat: null }, 2)).toBeNull();
    expect(scaleMacros({ calories: 10, protein: 600, carbs: null, fat: null }, 2)).toBeNull();
  });
  it('scales the label numbers with the servings, leaving blanks out and refusing more than a meal can hold', () => {
    expect(scaleLabel({ sugar: 18, addedSugar: 0, sodium: 481 }, 0.5)).toEqual({ sugar: 9, addedSugar: 0, sodium: 241 });
    expect(scaleLabel({ fiber: 3.3 }, 2)).toEqual({ fiber: 6.6 });
    expect(scaleLabel({}, 2)).toEqual({});
    expect(scaleLabel({ sodium: 60000 }, 2)).toBeNull();
  });
  it('reads typed boxes into numbers, skipping blank and unreadable ones', () => {
    expect(typedLabel({ sugar: '18', addedSugar: ' ', fiber: 'x', satFat: '', sodium: '480' })).toEqual({ sugar: 18, sodium: 480 });
  });
});

describe('fitLabel', () => {
  it('keeps everything that still fits, equal included', () => {
    const label = { sugar: 8, addedSugar: 8, fiber: 40, satFat: 5, sodium: 900 };
    expect(fitLabel(label, { carbs: 8, fat: 5 })).toEqual({ keep: label, off: [] });
    expect(fitLabel(label, { carbs: null, fat: null }).off).toEqual([]);
  });
  it('without total sugars, added sugars is checked against carbs', () => {
    expect(fitLabel({ sugar: 12, addedSugar: 6 }, { carbs: 8, fat: null }).keep).toEqual({ addedSugar: 6 });
    expect(fitLabel({ sugar: 12, addedSugar: 9 }, { carbs: 8, fat: null }).off.map((o) => o.key)).toEqual(['sugar', 'addedSugar']);
  });
  it('what is left never has a problem', () => {
    const v = [undefined, 0, 4, 9];
    for (const sugar of v) for (const addedSugar of v) for (const satFat of v) for (const carbs of [null, 0, 5, 9]) for (const fat of [null, 0, 5]) {
      const label = { ...(sugar === undefined ? {} : { sugar }), ...(addedSugar === undefined ? {} : { addedSugar }), ...(satFat === undefined ? {} : { satFat }), fiber: 3 };
      const { keep, off } = fitLabel(label, { carbs, fat });
      expect(labelProblems(keep, { carbs, fat })).toEqual([]);
      expect(off.length > 0).toBe(labelProblems(label, { carbs, fat }).length > 0);
      expect(keep.fiber).toBe(3);
    }
  });
});
