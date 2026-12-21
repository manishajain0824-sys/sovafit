import { describe, expect, it } from 'vitest';
import { mergeShoppingLines, planShoppingLines, shoppingLineKey } from '@caltracker/shared';
import type { MobilePlanItem, PlanData } from './meal-plan-logic';
import { canToggleRow, shoppingRows, shoppingSources, weekShoppingMeals, type ShoppingItemRow } from './shopping-logic';

const base = { week: 1, protein: 0, carbs: 0, fat: 0, kcal: 300, servingLabel: 'serving', quantity: 1, altGroup: null, position: 0 };
const item = (o: Partial<MobilePlanItem> & Pick<MobilePlanItem, 'id' | 'day' | 'slot' | 'kind' | 'name'>): MobilePlanItem => ({
  ...base,
  recipeVersionId: null,
  shop: { grams: null, recipeVersionId: null, coachMealId: null },
  ...o,
});

const data: PlanData = {
  assignment: { id: 'a1', name: 'Plan', versionId: 'pv', cycleWeeks: 1, startsOn: '2026-12-21', endsOn: '2027-01-31' },
  items: [
    item({ id: 'i1', day: 1, slot: 'Lunch', kind: 'recipe', name: 'Chicken rice bowl', altGroup: 1, shop: { grams: 500, recipeVersionId: 'vBowl', coachMealId: null } }),
    item({ id: 'i2', day: 1, slot: 'Lunch', kind: 'food', name: 'Tofu', altGroup: 1, position: 1, shop: { grams: 200, recipeVersionId: null, coachMealId: null } }),
    item({ id: 'i3', day: 1, slot: 'Snack', kind: 'quick', name: 'Coffee' }),
    item({ id: 'i4', day: 2, slot: 'Dinner', kind: 'coach_meal', name: 'Egg wrap', shop: { grams: null, recipeVersionId: null, coachMealId: 'c1' } }),
    item({ id: 'i5', day: 3, slot: 'Dinner', kind: 'pick', name: 'Pick' }),
    item({ id: 'i6', day: 4, slot: 'Dinner', kind: 'pick', name: 'Pick' }),
    item({ id: 'i7', day: 5, slot: 'Lunch', kind: 'food', name: 'Greek yogurt', shop: { grams: 150, recipeVersionId: null, coachMealId: null } }),
  ],
  overrides: [{ day: '2026-12-26', slot: 'Lunch', items: [item({ id: 'o1', day: 1, slot: 'Lunch', kind: 'food', name: 'Oats', shop: { grams: 80, recipeVersionId: null, coachMealId: null } })] }],
  choices: [
    { day: '2026-12-23', slot: 'Dinner', kind: 'pick', planItemId: 'i5', item: null, picks: [{ recipeId: 'rBake', servings: 2 }] },
    { day: '2026-12-25', slot: 'Lunch', kind: 'swap', planItemId: 'i7', item: item({ id: 's1', day: 1, slot: 'Lunch', kind: 'recipe', name: 'Salmon tray bake', shop: { grams: 400, recipeVersionId: 'vBake', coachMealId: null } }), picks: [] },
  ],
};
const book = [{ recipeId: 'rBake', versionId: 'vBake', name: 'Salmon tray bake' }];

describe('weekShoppingMeals', () => {
  it('counts the first "or" option, applies the coach day change, swaps and picks', () => {
    const days = weekShoppingMeals(data, '2026-12-21', book);
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual([{ kind: 'recipe', name: 'Chicken rice bowl', versionId: 'vBowl', grams: 500 }, { kind: 'skip' }]);
    expect(days[1]).toEqual([{ kind: 'coach_meal', name: 'Egg wrap', coachMealId: 'c1' }]);
    expect(days[2]).toEqual([{ kind: 'recipe', name: 'Salmon tray bake', versionId: 'vBake', servings: 2 }]);
    expect(days[3]).toEqual([{ kind: 'skip' }]);
    expect(days[4]).toEqual([{ kind: 'recipe', name: 'Salmon tray bake', versionId: 'vBake', grams: 400 }]);
    expect(days[5]).toEqual([{ kind: 'food', name: 'Oats', grams: 80, servingLabel: 'serving' }]);
    expect(days[6]).toEqual([]);
  });

  it('has no meals outside the plan', () => {
    expect(weekShoppingMeals(data, '2026-12-14', book).flat()).toEqual([]);
  });

  it('lists the recipe versions and coach meals to read', () => {
    expect(shoppingSources(weekShoppingMeals(data, '2026-12-21', book))).toEqual({ versionIds: ['vBowl', 'vBake'], coachMealIds: ['c1'] });
  });
});

describe('shoppingRows', () => {
  const lines = mergeShoppingLines(
    planShoppingLines([[{ kind: 'food', name: 'Chicken breast', grams: 540 }, { kind: 'food', name: 'Basmati rice', grams: 300 }]], {}, {}),
  );
  const rice = shoppingLineKey('Basmati rice', 'g');
  const items: ShoppingItemRow[] = [
    { id: 'p1', list_id: 'L', source: 'plan', name: 'Basmati rice', amount: null, plan_key: rice, checked: true, created_at: '2026-12-20T10:00:00Z' },
    { id: 'p2', list_id: 'L', source: 'plan', name: 'Gone', amount: null, plan_key: 'g:gone', checked: true, created_at: '2026-12-20T10:00:00Z' },
    { id: 'o1', list_id: 'L', source: 'own', name: 'Bananas', amount: '6', plan_key: null, checked: false, created_at: '2026-12-20T09:00:00Z' },
    { id: 'o2', list_id: 'L', source: 'own', name: 'Milk', amount: null, plan_key: null, checked: false, created_at: '2026-12-20T11:00:00Z' },
  ];

  it('puts own items first, then plan lines; ticked lines move to Already have; stale ticks are ignored', () => {
    const r = shoppingRows(lines, items);
    expect(r.toBuy.map((x) => [x.name, x.sub, x.amount])).toEqual([
      ['Bananas', 'Added by you', '6'],
      ['Milk', 'Added by you', ''],
      ['Chicken breast', 'Chicken breast · 1 meal', '540 g'],
    ]);
    expect(r.have.map((x) => [x.name, x.amount, x.itemId])).toEqual([['Basmati rice', '300 g', 'p1']]);
    expect(r.total).toBe(4);
  });

  it('shows only own items on an own list', () => {
    const r = shoppingRows([], items.filter((i) => i.source === 'own'));
    expect(r.toBuy.map((x) => x.name)).toEqual(['Bananas', 'Milk']);
    expect(r.have).toEqual([]);
  });
});

describe('swapped-in meals without grams', () => {
  it('uses the quantity: grams when the serving label carries a weight, else servings of a recipe', () => {
    const swapTo = (o: Partial<MobilePlanItem> & Pick<MobilePlanItem, 'kind' | 'name'>): PlanData => ({
      ...data,
      choices: [{ ...data.choices[1], item: item({ id: 's2', day: 5, slot: 'Lunch', ...o }) }],
    });
    const friday = (d: PlanData) => weekShoppingMeals(d, '2026-12-21', book)[4];
    expect(friday(swapTo({ kind: 'recipe', name: 'Salmon tray bake', quantity: 2, shop: { grams: null, recipeVersionId: 'vBake', coachMealId: null } }))).toEqual([{ kind: 'recipe', name: 'Salmon tray bake', versionId: 'vBake', grams: null, servings: 2 }]);
    expect(friday(swapTo({ kind: 'food', name: 'Rice', servingLabel: 'g', quantity: 150 }))).toEqual([{ kind: 'food', name: 'Rice', grams: 150, servingLabel: 'g' }]);
    expect(friday(swapTo({ kind: 'food', name: 'Rice', servingLabel: '100 g', quantity: 1.5 }))).toEqual([{ kind: 'food', name: 'Rice', grams: 150, servingLabel: '100 g' }]);
    expect(friday(swapTo({ kind: 'food', name: 'Almonds', servingLabel: 'oz', quantity: 1 }))).toEqual([{ kind: 'food', name: 'Almonds', grams: 28.3, servingLabel: 'oz' }]);
    expect(friday(swapTo({ kind: 'food', name: 'Granola', servingLabel: '1 serving (40 g)', quantity: 2 }))).toEqual([{ kind: 'food', name: 'Granola', grams: 80, servingLabel: '1 serving (40 g)' }]);
    expect(friday(swapTo({ kind: 'food', name: 'Apple', servingLabel: 'medium', quantity: 2 }))).toEqual([{ kind: 'food', name: 'Apple', grams: null, servingLabel: 'medium' }]);
    const bake = { kind: 'recipe' as const, name: 'Salmon tray bake', shop: { grams: null, recipeVersionId: 'vBake', coachMealId: null } };
    expect(friday(swapTo({ ...bake, servingLabel: 'g', quantity: 300 }))).toEqual([{ kind: 'recipe', name: 'Salmon tray bake', versionId: 'vBake', grams: 300 }]);
    expect(friday(swapTo({ ...bake, servingLabel: '100 g', quantity: 2.5 }))).toEqual([{ kind: 'recipe', name: 'Salmon tray bake', versionId: 'vBake', grams: 250 }]);
  });
});

describe('canToggleRow', () => {
  const row = { key: 'k', name: 'Rice', sub: '', amount: '', checked: false, own: false, itemId: null, planKey: 'g:rice' };
  it('ignores a tap while a change is saving or on a row not saved yet', () => {
    expect(canToggleRow(row, false)).toBe(true);
    expect(canToggleRow({ ...row, itemId: 'abc' }, false)).toBe(true);
    expect(canToggleRow(row, true)).toBe(false);
    expect(canToggleRow({ ...row, itemId: 'temp:g:rice' }, false)).toBe(false);
  });
});
