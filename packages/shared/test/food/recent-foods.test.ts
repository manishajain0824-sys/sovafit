import { describe, expect, it } from 'vitest';
import {
  amountLabel,
  mealsYouLogged,
  pickedTotal,
  recentDayLabel,
  recentFrequentFoods,
  scaleLoggedItem,
  usualAmount,
  type LoggedItem,
} from '../../src/food/recent-foods';

const TZ = 'UTC';
let n = 0;
function item(p: Partial<LoggedItem> & Pick<LoggedItem, 'foodId' | 'mealId'>): LoggedItem {
  n += 1;
  return {
    id: `i${n}`,
    versionId: `v-${p.foodId}`,
    position: 0,
    name: p.foodId,
    servingLabel: 'g',
    quantity: 100,
    kcal: 100,
    protein: 1,
    carbs: 2,
    fat: 3,
    eatenOn: '2026-12-16',
    eatenAt: '2026-12-16T08:00:00Z',
    ...p,
  };
}

describe('usualAmount', () => {
  it('is null with no uses', () => {
    expect(usualAmount([])).toBeNull();
  });
  it('is the amount used most often', () => {
    const uses = [
      { servingLabel: 'g', quantity: 40, eatenAt: '2026-12-10T08:00:00Z' },
      { servingLabel: 'g', quantity: 60, eatenAt: '2026-12-15T08:00:00Z' },
      { servingLabel: 'g', quantity: 40, eatenAt: '2026-12-12T08:00:00Z' },
    ];
    expect(usualAmount(uses)).toEqual({ servingLabel: 'g', quantity: 40 });
  });
  it('breaks a tie with the most recent use', () => {
    const uses = [
      { servingLabel: 'g', quantity: 40, eatenAt: '2026-12-10T08:00:00Z' },
      { servingLabel: 'medium', quantity: 1, eatenAt: '2026-12-15T08:00:00Z' },
    ];
    expect(usualAmount(uses)).toEqual({ servingLabel: 'medium', quantity: 1 });
  });
  it('counts the same serving whatever its case or spaces', () => {
    const uses = [
      { servingLabel: 'Cup ', quantity: 1, eatenAt: '2026-12-10T08:00:00Z' },
      { servingLabel: 'cup', quantity: 1, eatenAt: '2026-12-11T08:00:00Z' },
      { servingLabel: 'g', quantity: 200, eatenAt: '2026-12-15T08:00:00Z' },
    ];
    expect(usualAmount(uses)).toEqual({ servingLabel: 'cup', quantity: 1 });
  });
});

describe('recentFrequentFoods', () => {
  const today = '2026-12-19';
  it('puts the most used food first, then the most recent, then A to Z', () => {
    const items = [
      item({ foodId: 'banana', name: 'Banana', mealId: 'm1', eatenAt: '2026-12-18T08:00:00Z', eatenOn: '2026-12-18' }),
      item({ foodId: 'oats', name: 'Rolled oats', mealId: 'm1', eatenAt: '2026-12-18T08:00:00Z', eatenOn: '2026-12-18' }),
      item({ foodId: 'oats', name: 'Rolled oats', mealId: 'm2', eatenAt: '2026-12-10T08:00:00Z', eatenOn: '2026-12-10' }),
      item({ foodId: 'rice', name: 'White rice', mealId: 'm3', eatenAt: '2026-12-12T12:00:00Z', eatenOn: '2026-12-12' }),
      item({ foodId: 'apple', name: 'Apple', mealId: 'm3', eatenAt: '2026-12-12T12:00:00Z', eatenOn: '2026-12-12' }),
    ];
    expect(recentFrequentFoods(items, today).map((f) => f.foodId)).toEqual(['oats', 'banana', 'apple', 'rice']);
  });
  it('counts a food once per meal and gives its usual amount with the numbers logged at that amount', () => {
    const items = [
      item({ foodId: 'oats', mealId: 'm1', quantity: 40, kcal: 150, protein: 5.3, carbs: 27, fat: 2.6, eatenAt: '2026-12-11T08:00:00Z', eatenOn: '2026-12-11' }),
      item({ foodId: 'oats', mealId: 'm1', quantity: 40, kcal: 150, eatenAt: '2026-12-11T08:00:00Z', eatenOn: '2026-12-11' }),
      item({ foodId: 'oats', mealId: 'm2', quantity: 40, kcal: 150, protein: 5.3, carbs: 27, fat: 2.6, eatenAt: '2026-12-12T08:00:00Z', eatenOn: '2026-12-12' }),
      item({ foodId: 'oats', mealId: 'm3', quantity: 60, kcal: 225, eatenAt: '2026-12-18T08:00:00Z', eatenOn: '2026-12-18' }),
    ];
    const [oats] = recentFrequentFoods(items, today);
    expect(oats).toMatchObject({ foodId: 'oats', versionId: 'v-oats', count: 3, usual: { servingLabel: 'g', quantity: 40 }, macros: { kcal: 150, protein: 5.3, carbs: 27, fat: 2.6 }, lastAt: '2026-12-18T08:00:00Z' });
  });
  it('leaves out foods last eaten before the window and keeps the limit', () => {
    const items = [
      item({ foodId: 'old', mealId: 'm0', eatenOn: '2026-09-01', eatenAt: '2026-09-01T08:00:00Z' }),
      ...['a', 'b', 'c'].map((f) => item({ foodId: f, mealId: `m-${f}` })),
    ];
    const out = recentFrequentFoods(items, today, { limit: 2 });
    expect(out).toHaveLength(2);
    expect(out.map((f) => f.foodId)).not.toContain('old');
  });
  it('adds at the version it was last logged with at the usual amount, so the numbers shown are the numbers added', () => {
    const items = [
      item({ foodId: 'x', versionId: 'old', mealId: 'm1', quantity: 40, kcal: 150, eatenAt: '2026-12-10T08:00:00Z', eatenOn: '2026-12-10' }),
      item({ foodId: 'x', versionId: 'mid', mealId: 'm2', quantity: 40, kcal: 160, eatenAt: '2026-12-12T08:00:00Z', eatenOn: '2026-12-12' }),
      item({ foodId: 'x', versionId: 'new', mealId: 'm3', quantity: 90, kcal: 400, eatenAt: '2026-12-15T08:00:00Z', eatenOn: '2026-12-15' }),
    ];
    expect(recentFrequentFoods(items, today)[0]).toMatchObject({ versionId: 'mid', usual: { quantity: 40 }, macros: { kcal: 160 } });
  });
  it('names the food as it was last logged', () => {
    const items = [
      item({ foodId: 'x', name: 'Old name', mealId: 'm1', eatenAt: '2026-12-10T08:00:00Z', eatenOn: '2026-12-10' }),
      item({ foodId: 'x', name: 'New name', mealId: 'm2', eatenAt: '2026-12-15T08:00:00Z', eatenOn: '2026-12-15' }),
    ];
    expect(recentFrequentFoods(items, today)[0]?.name).toBe('New name');
  });
});

describe('mealsYouLogged', () => {
  const today = '2026-12-19';
  const wed = { eatenOn: '2026-12-16', eatenAt: '2026-12-16T08:00:00Z' };
  const breakfast = [
    item({ foodId: 'milk', name: 'Semi-skimmed milk', mealId: 'b1', position: 2, kcal: 38, ...wed }),
    item({ foodId: 'oats', name: 'Rolled oats', mealId: 'b1', position: 0, kcal: 150, ...wed }),
    item({ foodId: 'banana', name: 'Banana', mealId: 'b1', position: 1, kcal: 105, ...wed }),
  ];
  it('lists what is in each meal, its slot, day and kcal, newest first', () => {
    const lunch = [
      item({ foodId: 'chicken', name: 'Chicken breast', mealId: 'l1', kcal: 248, eatenOn: '2026-12-18', eatenAt: '2026-12-18T12:30:00Z' }),
      item({ foodId: 'rice', name: 'White rice', mealId: 'l1', position: 1, kcal: 195.4, eatenOn: '2026-12-18', eatenAt: '2026-12-18T12:30:00Z' }),
    ];
    const out = mealsYouLogged([...breakfast, ...lunch], today, { timeZone: TZ });
    expect(out.map((m) => m.mealId)).toEqual(['l1', 'b1']);
    expect(out[1]).toMatchObject({ slot: 'Breakfast', eatenOn: '2026-12-16', kcal: 293, contents: 'Rolled oats, Banana, Semi-skimmed milk' });
    expect(out[1]?.items.map((i) => i.foodId)).toEqual(['oats', 'banana', 'milk']);
    expect(out[0]).toMatchObject({ slot: 'Lunch', kcal: 443 });
  });
  it('leaves out single-food meals (they are in the foods list) and shows the same meal only once', () => {
    const again = breakfast.map((i) => ({ ...i, id: `${i.id}-again`, mealId: 'b2', eatenOn: '2026-12-18', eatenAt: '2026-12-18T08:00:00Z' }));
    const single = [item({ foodId: 'apple', mealId: 's1', eatenOn: '2026-12-18', eatenAt: '2026-12-18T16:00:00Z' })];
    const out = mealsYouLogged([...breakfast, ...again, ...single], today, { timeZone: TZ });
    expect(out.map((m) => m.mealId)).toEqual(['b2']);
  });
  it('shortens a long list of contents', () => {
    const big = ['A', 'B', 'C', 'D', 'E', 'F'].map((x, i) => item({ foodId: x, name: x, mealId: 'big', position: i }));
    expect(mealsYouLogged(big, today, { timeZone: TZ })[0]?.contents).toBe('A, B, C, D + 2 more');
  });
  it('shows a repeated food once with ×2', () => {
    const rep = [item({ foodId: 'banana', name: 'Banana, raw', mealId: 'r', position: 0 }), item({ foodId: 'banana', name: 'Banana, raw', mealId: 'r', position: 1 }), item({ foodId: 'oats', name: 'Oats', mealId: 'r', position: 2 })];
    expect(mealsYouLogged(rep, today, { timeZone: TZ })[0]?.contents).toBe('Banana, raw ×2, Oats');
  });
  it('keeps to the window and the limit', () => {
    const old = breakfast.map((i) => ({ ...i, mealId: 'old', foodId: `${i.foodId}-o`, eatenOn: '2026-10-01', eatenAt: '2026-10-01T08:00:00Z' }));
    expect(mealsYouLogged([...old, ...breakfast], today, { timeZone: TZ }).map((m) => m.mealId)).toEqual(['b1']);
    expect(mealsYouLogged(breakfast, today, { timeZone: TZ, limit: 0 })).toEqual([]);
  });
});

describe('recentDayLabel', () => {
  it('reads today, yesterday, last <day> within a week, else the date', () => {
    expect(recentDayLabel('2026-12-19', '2026-12-19')).toBe('today');
    expect(recentDayLabel('2026-12-18', '2026-12-19')).toBe('yesterday');
    expect(recentDayLabel('2026-12-16', '2026-12-19')).toBe('last Wed');
    expect(recentDayLabel('2026-12-01', '2026-12-19')).not.toMatch(/^last/);
  });
});

describe('amountLabel', () => {
  it('reads grams and ml as a number with the unit, anything else as a count of the serving', () => {
    expect(amountLabel({ servingLabel: 'g', quantity: 40 })).toBe('40 g');
    expect(amountLabel({ servingLabel: 'ml', quantity: 80 })).toBe('80 ml');
    expect(amountLabel({ servingLabel: 'medium', quantity: 1 })).toBe('1 medium');
    expect(amountLabel({ servingLabel: '100 g', quantity: 1.5 })).toBe('1.5 × 100 g');
  });
});

describe('scaleLoggedItem and pickedTotal', () => {
  const oats = item({ foodId: 'oats', mealId: 'm', quantity: 40, kcal: 150, protein: 5.3, carbs: 27, fat: 2.6 });
  it('scales the logged numbers to a new amount', () => {
    expect(scaleLoggedItem(oats, 60)).toEqual({ kcal: 225, protein: 7.95, carbs: 40.5, fat: 3.9 });
    expect(scaleLoggedItem({ ...oats, quantity: 0 }, 60)).toEqual({ kcal: 0, protein: 0, carbs: 0, fat: 0 });
  });
  it('adds up only ticked foods with a usable amount', () => {
    const milk = item({ foodId: 'milk', mealId: 'm', quantity: 80, kcal: 38 });
    const banana = item({ foodId: 'banana', mealId: 'm', servingLabel: 'medium', quantity: 1, kcal: 105 });
    const t = pickedTotal([
      { item: oats, on: true, quantity: 60 },
      { item: banana, on: true, quantity: 1 },
      { item: milk, on: false, quantity: 80 },
      { item: milk, on: true, quantity: null },
    ]);
    expect(t.count).toBe(2);
    expect(t.kcal).toBe(330);
  });
});
