import { describe, expect, it } from 'vitest';
import { emptyNutrients, type RecipeFormIngredient } from '@caltracker/shared';
import { setPendingIngredient, takePendingIngredient, withIngredient } from './recipe-draft';

const ing = (id: string, quantity = 1, servingLabel = '100 g'): RecipeFormIngredient => ({
  foodVersionId: id,
  servingLabel,
  quantity,
  snapshot: { name: id, brand: null, source: 'usda', per100g: { ...emptyNutrients(), kcal: 100 }, servings: [] },
});

describe('pending ingredient hand-off', () => {
  it('is given once, then gone', () => {
    setPendingIngredient(ing('a'));
    expect(takePendingIngredient()?.foodVersionId).toBe('a');
    expect(takePendingIngredient()).toBeNull();
  });
});

describe('withIngredient', () => {
  it('appends a new food', () => {
    expect(withIngredient([ing('a')], ing('b')).map((i) => i.foodVersionId)).toEqual(['a', 'b']);
  });
  it('adds to the amount of the same food at the same serving', () => {
    const out = withIngredient([ing('a', 1.5)], ing('a', 0.25));
    expect(out).toHaveLength(1);
    expect(out[0]?.quantity).toBe(1.75);
  });
  it('keeps a different serving of the same food as its own line', () => {
    expect(withIngredient([ing('a')], ing('a', 1, 'g'))).toHaveLength(2);
  });
  it('stops at 60 ingredients', () => {
    const full = Array.from({ length: 60 }, (_, k) => ing(`f${k}`));
    expect(withIngredient(full, ing('new'))).toHaveLength(60);
  });
});
