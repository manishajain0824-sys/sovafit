import { describe, expect, it } from 'vitest';
import { planMealsOf } from './meal-plan-client';
import type { PlanRow } from './meal-plan-builder';

const row = (over: Partial<PlanRow>): PlanRow => ({ id: 'a', week: 1, day: 1, slot: 'Lunch', position: 0, alt_group: null, kind: 'quick', food_version_id: null, recipe_version_id: null, coach_meal_id: null, serving_label: null, quantity: null, name: 'Soup', kcal: 400, protein_g: 20, carbs_g: 40, fat_g: 10, ...over });

describe('planMealsOf', () => {
  it('lists each distinct meal once, with refs, and leaves recipe-book slots out', () => {
    const out = planMealsOf([
      row({ id: '1', kind: 'recipe', recipe_version_id: 'rv1', serving_label: '1 serving', quantity: 1, name: 'Bowl' }),
      row({ id: '2', day: 2, kind: 'recipe', recipe_version_id: 'rv1', serving_label: '1 serving', quantity: 1, name: 'Bowl' }),
      row({ id: '3', slot: 'Snack', kind: 'pick', name: 'Pick from recipe book' }),
      row({ id: '4', slot: 'Dinner', name: 'Soup' }),
    ]);
    expect(out.map((m) => [m.slot, m.item.name, m.item.refId])).toEqual([['Lunch', 'Bowl', 'rv1'], ['Dinner', 'Soup', null]]);
    expect(out[0]!.item).toMatchObject({ kind: 'recipe', servingLabel: '1 serving', quantity: 1, kcal: 400 });
  });
});
