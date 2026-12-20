import { describe, expect, it } from 'vitest';
import { indexSwapNotes, planMealsOf } from './meal-plan-client';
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

describe('indexSwapNotes', () => {
  it('keys the bell lines by swap and marks unread ones', () => {
    const m = indexSwapNotes([
      { id: 'n1', plan_choice_id: 'c1', read_at: null },
      { id: 'n2', plan_choice_id: 'c2', read_at: '2026-12-20T08:00:00Z' },
      { id: 'n3', plan_choice_id: null, read_at: null },
    ]);
    expect(m.get('c1')).toEqual({ id: 'n1', unread: true });
    expect(m.get('c2')).toEqual({ id: 'n2', unread: false });
    expect(m.size).toBe(2);
  });
});
