import { describe, expect, it } from 'vitest';
import { hiddenKey, mealSignature, mealsYouLogged, type HistoryMeal, type LoggedItem, type MealSearchItem } from '@caltracker/shared';
import { addButtonTitle, isWholeMeal, loggedMealBox, mealBoxAt, mealNumbersAt, pastMealBox, recipeBox, servingsText, stepServings } from './serving-sheet';

const today = '2026-12-24';
const food = (o: Partial<LoggedItem>): LoggedItem => ({ id: 'i', versionId: 'v', mealId: 'm1', position: 0, foodId: 'f', name: 'Rice', servingLabel: 'g', quantity: 200, kcal: 243, protein: 4.8, carbs: 53.3, fat: 0.4, eatenOn: '2026-12-23', eatenAt: '2026-12-23T13:00:00Z', mealType: 'lunch', ...o });
const kadhi = food({ id: 'k', versionId: 'vk', foodId: 'fk', name: 'Kadhi (no pakora)', kcal: 168, protein: 5.3, carbs: 12.5, fat: 10.9 });
const rice = food({ position: 1 });
const meal = (o: Partial<MealSearchItem> = {}): MealSearchItem => ({ key: 'k', source: 'own', name: 'Lunch', unnamed: true, macros: { calories: 411, protein: 10, carbs: 66, fat: 11 }, coachMealId: null, count: 1, lastEatenAt: '2026-12-23T13:00:00Z', lastEatenOn: '2026-12-23', lastMealId: 'm1', lastMealType: 'lunch', ...o });

describe('servings of the meal box', () => {
  it('steps by a half, never below a half', () => {
    expect(stepServings('1', 1)).toBe('1.5');
    expect(stepServings('1', -1)).toBe('0.5');
    expect(stepServings('0.5', -1)).toBe('0.5');
    expect(stepServings('', 1)).toBe('0.5');
  });
  it('from between halves goes to the next half, and - never raises a typed quarter', () => {
    expect(stepServings('2.25', 1)).toBe('2.5');
    expect(stepServings('2.25', -1)).toBe('2');
    expect(stepServings('0.25', -1)).toBe('0.25');
    expect(stepServings('0.25', 1)).toBe('0.5');
  });
  it('stops at the most the box takes, and says so instead of asking for more than 0', () => {
    expect(stepServings('10000', 1)).toBe('10000');
    expect(stepServings('9999.8', 1)).toBe('10000');
    expect(stepServings('20000', 1)).toBe('10000');
    expect(stepServings('20000', -1)).toBe('9999.5');
    const box = loggedMealBox(meal(), 'x', [], today);
    expect(mealBoxAt(box, '10001')).toMatchObject({ servings: null, problem: 'Enter 10,000 servings or fewer.' });
    expect(mealBoxAt(box, '10000').problem).toBe('That is more than one meal can hold. Try fewer servings.');
  });
  it('reads as people say it', () => {
    expect([0.5, 1, 1.5, 2].map(servingsText)).toEqual(['½ serving', '1 serving', '1.5 servings', '2 servings']);
  });
});

describe('mealBoxAt: foods', () => {
  const box = loggedMealBox(meal(), 'Kadhi (no pakora), Rice', [rice, kadhi], today);
  it('lists the foods in meal order, with the slot and day', () => {
    expect(box.sub).toBe('Lunch · Yesterday');
    expect(box.items.map((i) => i.name)).toEqual(['Kadhi (no pakora)', 'Rice']);
  });
  it("carries the same hide key and logged time as the meal's row in Meals you logged", () => {
    const later = { ...rice, loggedAt: '2026-12-24T09:00:00Z' };
    const row = mealsYouLogged([kadhi, later], today)[0];
    const card = loggedMealBox(meal(), 'x', [later, kadhi], today).card!;
    expect(card.hideKey).toBe(hiddenKey(mealSignature([kadhi, later])));
    expect({ hideKey: card.hideKey, lastLoggedAt: card.lastLoggedAt }).toEqual({ hideKey: row.hideKey, lastLoggedAt: '2026-12-24T09:00:00Z' });
    expect(row.lastLoggedAt).toBe('2026-12-24T09:00:00Z');
  });
  it('scales each food and the kcal together, so what is shown is what is added', () => {
    expect(mealBoxAt(box, '2')).toEqual({ servings: 2, kcal: 822, problem: null, foods: [{ versionId: 'vk', servingLabel: 'g', quantity: 400 }, { versionId: 'v', servingLabel: 'g', quantity: 400 }] });
    expect(mealBoxAt(box, '0.5').foods[1]?.quantity).toBe(100);
  });
  it('refuses nothing typed, zero, and more than one food can hold', () => {
    expect(mealBoxAt(box, '')).toMatchObject({ servings: null, kcal: null, problem: 'Enter servings above 0.' });
    expect(mealBoxAt(box, '0').problem).toBe('Enter servings above 0.');
    expect(mealBoxAt(box, '30').problem).toBe('That is more than one food can hold. Try fewer servings.');
  });
});

describe('only part of the meal could be read (a recipe, a deleted food, past 400 items)', () => {
  const big = { calories: 800, protein: 40, carbs: 90, fat: 25 };
  it('knows the whole meal by its calories, within 1', () => {
    expect(isWholeMeal([kadhi, rice], 411)).toBe(true);
    expect(isWholeMeal([kadhi, rice], 412)).toBe(true);
    expect(isWholeMeal([kadhi, rice], 413)).toBe(false);
    expect(isWholeMeal([rice], 411)).toBe(false);
    expect(isWholeMeal([rice], null)).toBe(false);
    expect(isWholeMeal([], 0)).toBe(false);
  });
  it('a meal row adds its own numbers, never just the rice', () => {
    const box = loggedMealBox(meal({ macros: big }), 'Lunch', [rice], today);
    expect(box).toMatchObject({ items: [], card: null });
    expect(mealBoxAt(box, '1')).toEqual({ servings: 1, kcal: 800, problem: null, foods: [], macros: big });
  });
  const card = { hideKey: 'k1', lastLoggedAt: '2026-12-23T13:05:00Z', mealId: 'm1', slot: 'Lunch' as const, eatenOn: '2026-12-23', eatenAt: '2026-12-23T13:00:00Z', items: [kadhi, rice], contents: 'Kadhi (no pakora), Rice', kcal: 411 };
  const saved = (o: Partial<HistoryMeal> = {}): HistoryMeal => ({ id: 'm1', eatenOn: '2026-12-23', eatenAt: '2026-12-23T13:00:00Z', name: null, macros: { ...big, calories: 411 }, hasPhoto: false, coachMealId: null, ...o });
  it('"Add all N" does the same', () => {
    const box = pastMealBox(card, today, saved({ macros: big }))!;
    expect(box).toMatchObject({ key: 'meal:m1', items: [], card: null, meal: { name: 'Kadhi (no pakora), Rice', unnamed: true } });
    expect(mealBoxAt(box, '2')).toMatchObject({ kcal: 1600, foods: [], macros: { calories: 1600 } });
    expect(pastMealBox(card, today, saved({ macros: big, name: 'Big lunch' }))?.meal).toMatchObject({ name: 'Big lunch', unnamed: false });
  });
  it('"Add all N" keeps the foods when they are the whole meal', () => {
    expect(pastMealBox(card, today, saved())).toMatchObject({ items: card.items, card, meal: null });
  });
  it('a meal that is not in the history opens no box: its foods may be only a part, and its numbers are not known', () => {
    expect(pastMealBox(card, today, undefined)).toBeNull();
  });
  it('its numbers can be logged again on the same day: not a copy, which is logged once a day', () => {
    expect(pastMealBox(card, today, saved({ macros: big }))?.meal?.key).toBe('again:m1');
  });
  it('the same past meal is the same source in both lists', () => {
    expect(pastMealBox(card, today, saved())?.source).toBe('m1');
    expect(loggedMealBox(meal({ lastMealId: 'm1' }), 'x', [], today).source).toBe('m1');
    expect(loggedMealBox(meal({ key: 'c1', lastMealId: null }), 'x', [], today).source).toBe('c1');
  });
});

describe('mealNumbersAt: a meal row with no signal', () => {
  it('gives the numbers of the servings chosen, also for a meal made of foods', () => {
    expect(mealNumbersAt(loggedMealBox(meal(), 'x', [rice, kadhi], today), 2)).toEqual({ macros: { calories: 822, protein: 20, carbs: 132, fat: 22 } });
    expect(mealNumbersAt(loggedMealBox(meal({ label: { sugar: 5 } }), 'x', [], today), 2)?.label).toEqual({ sugar: 10 });
    expect(mealNumbersAt(loggedMealBox(meal(), 'x', [], today), 100)).toBeNull();
  });
});

describe('mealBoxAt: a meal with typed calories only', () => {
  const box = loggedMealBox(meal({ name: 'Cafe lunch', unnamed: false }), 'Cafe lunch', [], today);
  it('scales the four numbers, keeping blanks blank', () => {
    const b = loggedMealBox(meal({ macros: { calories: 411, protein: null, carbs: 33.3, fat: 0 } }), 'x', [], today);
    expect(mealBoxAt(b, '0.5')).toEqual({ servings: 0.5, kcal: 206, problem: null, foods: [], macros: { calories: 206, protein: null, carbs: 16.7, fat: 0 } });
  });
  it('scales the typed label numbers with the servings', () => {
    const b = loggedMealBox(meal({ label: { sugar: 18, sodium: 480 } }), 'x', [], today);
    expect(mealBoxAt(b, '2').label).toEqual({ sugar: 36, sodium: 960 });
    expect(mealBoxAt(b, '1').label).toEqual({ sugar: 18, sodium: 480 });
    expect('label' in mealBoxAt(box, '2')).toBe(false);
    const salty = loggedMealBox(meal({ macros: { calories: 10, protein: null, carbs: null, fat: null }, label: { sodium: 60000 } }), 'x', [], today);
    expect(mealBoxAt(salty, '2').problem).toBe('That is more than one meal can hold. Try fewer servings.');
  });
  it('leaves the numbers exactly as they were at 1 serving', () => {
    expect(mealBoxAt(box, '1').macros).toEqual({ calories: 411, protein: 10, carbs: 66, fat: 11 });
  });
  it('a meal without calories shows none', () => {
    expect(mealBoxAt(loggedMealBox(meal({ macros: { calories: null, protein: 20, carbs: null, fat: null } }), 'x', [], today), '1').kcal).toBeNull();
  });
});

describe('pastMealBox and the button', () => {
  const card = { hideKey: 'k1', lastLoggedAt: '2026-12-23T13:05:00Z', mealId: 'm1', slot: 'Lunch' as const, eatenOn: '2026-12-23', eatenAt: '2026-12-23T13:00:00Z', items: [kadhi, rice], contents: 'Kadhi (no pakora), Rice', kcal: 411 };
  it('Meals you logged opens the same box, with the card for "one by one"', () => {
    const b = pastMealBox(card, today, { id: 'm1', eatenOn: '2026-12-23', eatenAt: card.eatenAt, name: null, macros: { calories: 411, protein: null, carbs: null, fat: null }, hasPhoto: false, coachMealId: null })!;
    expect(b).toMatchObject({ key: 'meal:m1', title: 'Kadhi (no pakora), Rice', sub: 'Lunch · Yesterday' });
    expect(b.card).toBe(card);
  });
  it('names how many foods go where', () => {
    expect(addButtonTitle(2, 'Breakfast')).toBe('Add 2 foods to Breakfast');
    expect(addButtonTitle(1, 'Breakfast')).toBe('Add 1 food to Breakfast');
    expect(addButtonTitle(0, 'Breakfast')).toBe('Add to Breakfast');
  });
});

describe('a meal last logged at 2 servings of its first log', () => {
  const box = loggedMealBox(meal(), 'x', [rice, kadhi], today, { servings: 2 });
  it('2 servings is the meal as it was last logged; 1 and ½ are parts of it', () => {
    expect(mealBoxAt(box, '2')).toMatchObject({ kcal: 411, foods: [{ quantity: 200 }, { quantity: 200 }] });
    expect(mealBoxAt(box, '1')).toMatchObject({ kcal: 206, foods: [{ quantity: 100 }, { quantity: 100 }] });
    expect(mealBoxAt(box, '0.5').foods[0]?.quantity).toBe(50);
    expect(mealNumbersAt(box, 2)?.macros).toEqual(meal().macros);
    expect(mealNumbersAt(box, 1)?.macros).toMatchObject({ protein: 5, carbs: 33 });
  });
  it('an odd size opens on exactly the logged amounts', () => {
    expect(mealBoxAt(loggedMealBox(meal(), 'x', [rice, kadhi], today, { servings: 1.38 }), '1.38')).toMatchObject({ kcal: 411, foods: [{ quantity: 200 }, { quantity: 200 }] });
  });
});

describe('a size that 2 decimals cannot hold: "1" is the first log exactly', () => {
  const at = (first: number, last: number, text?: string) => {
    const size = { servings: Math.round((last / first) * 100) / 100, exact: last / first };
    const box = loggedMealBox(meal({ macros: { calories: last, protein: null, carbs: null, fat: null } }), 'x', [food({ quantity: last, kcal: last })], today, size);
    return mealBoxAt(box, text ?? String(size.servings));
  };
  it('3 eggs, then 1', () => {
    expect(at(3, 1, '1')).toMatchObject({ kcal: 3, foods: [{ quantity: 3 }] });
    expect(at(3, 1, '2').foods[0]?.quantity).toBe(6);
  });
  it('1000 g, then 15 g', () => {
    expect(at(1000, 15, '1')).toMatchObject({ kcal: 1000, foods: [{ quantity: 1000 }] });
  });
  it('the number the box opens with is the last log as it was', () => {
    expect(at(3, 1)).toMatchObject({ servings: 0.33, kcal: 1, foods: [{ quantity: 1 }] });
    expect(at(1000, 15)).toMatchObject({ servings: 0.02, kcal: 15, foods: [{ quantity: 15 }] });
  });
  it('a meal without foods, by its numbers', () => {
    const box = loggedMealBox(meal({ macros: { calories: 100, protein: 1, carbs: 1, fat: 1 } }), 'x', [], today, { servings: 0.33, exact: 1 / 3 });
    expect(mealNumbersAt(box, 1)?.macros.calories).toBe(300);
    expect(mealNumbersAt(box, 0.33)?.macros.calories).toBe(100);
  });
  it('"Add all N" too', () => {
    const card = { hideKey: 'k1', lastLoggedAt: '2026-12-23T13:05:00Z', mealId: 'm1', mealIds: ['m1'], slot: 'Lunch' as const, eatenOn: '2026-12-23', eatenAt: '2026-12-23T13:00:00Z', items: [food({ quantity: 1, kcal: 1 })], contents: 'Egg', kcal: 1 };
    const box = pastMealBox(card, today, { id: 'm1', name: null, macros: { calories: 1, protein: 0, carbs: 0, fat: 0 } } as HistoryMeal, { servings: 0.33, exact: 1 / 3 })!;
    expect(mealBoxAt(box, '1').foods[0]?.quantity).toBe(3);
  });
});

describe('the names a row is known by', () => {
  it('a merged row keeps every size\'s key and meal, so its tick and a lost reply are found after it changes', () => {
    expect(loggedMealBox(meal({ key: 'new', lastMealId: 'm2' }), 'x', [], today, { servings: 2, keys: ['new', 'old'] }).keys).toEqual(['logged:new', 'logged:old']);
    const card = { hideKey: 'k1', lastLoggedAt: '2026-12-23T13:05:00Z', mealId: 'm2', mealIds: ['m2', 'm1'], slot: 'Lunch' as const, eatenOn: '2026-12-23', eatenAt: '2026-12-23T13:00:00Z', items: [rice], contents: 'Rice', kcal: 243 };
    expect(pastMealBox(card, today, { id: 'm2', name: null, macros: { calories: 243, protein: 0, carbs: 0, fat: 0 } } as HistoryMeal)?.keys).toEqual(['meal:m2', 'meal:m1']);
  });
});

describe('recipeBox (+ on a recipe in Assigned)', () => {
  const box = recipeBox({ id: 'r1', name: 'Turkey Tacos', versionId: 'rv1', perServing: { kcal: 420.4, protein: 30, carbs: 40, fat: 12, fiber: 6 } });

  it('opens at one serving, under the recipe name', () => {
    expect(box).toMatchObject({ key: 'recipe:r1', source: 'recipe:r1', title: 'Turkey Tacos', sub: '', servings: 1, items: [], meal: null });
    expect(mealBoxAt(box, '1')).toEqual({ servings: 1, kcal: 420, problem: null, foods: [{ versionId: 'rv1', servingLabel: '1 serving', quantity: 1, recipe: true }] });
  });

  it('follows the servings typed', () => {
    expect(mealBoxAt(box, '2')).toMatchObject({ kcal: 841, foods: [{ quantity: 2 }] });
  });

  it('adds nothing while the servings are not a number above 0', () => {
    expect(mealBoxAt(box, '0').foods).toEqual([]);
    expect(mealBoxAt(box, '0').problem).not.toBeNull();
  });

  it('has no numbers of its own to keep on the phone without signal', () => {
    expect(mealNumbersAt(box, 1)).toBeNull();
  });
});
