import { describe, expect, it } from 'vitest';
import type { LoggedItem, MealSearchItem } from '@caltracker/shared';
import { addButtonTitle, loggedMealBox, mealBoxAt, pastMealBox, servingsText, stepServings } from './serving-sheet';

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
  const card = { mealId: 'm1', slot: 'Lunch' as const, eatenOn: '2026-12-23', eatenAt: '2026-12-23T13:00:00Z', items: [kadhi, rice], contents: 'Kadhi (no pakora), Rice', kcal: 411 };
  it('Meals you logged opens the same box, with the card for "one by one"', () => {
    const b = pastMealBox(card, today);
    expect(b).toMatchObject({ key: 'meal:m1', title: 'Kadhi (no pakora), Rice', sub: 'Lunch · Yesterday' });
    expect(b.card).toBe(card);
  });
  it('names how many foods go where', () => {
    expect(addButtonTitle(2, 'Breakfast')).toBe('Add 2 foods to Breakfast');
    expect(addButtonTitle(1, 'Breakfast')).toBe('Add 1 food to Breakfast');
    expect(addButtonTitle(0, 'Breakfast')).toBe('Add to Breakfast');
  });
});
