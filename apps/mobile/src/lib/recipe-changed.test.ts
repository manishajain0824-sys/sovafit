import { describe, expect, it } from 'vitest';
import { emptyRecipeForm, type RecipeForm } from '@caltracker/shared';
import { recipeChanged } from './recipe-changed';

const line = (id: string, quantity = 1) => ({ foodVersionId: id, servingLabel: 'g', quantity, snapshot: { name: id } }) as unknown as RecipeForm['ingredients'][number];
const start: RecipeForm = { ...emptyRecipeForm(), ingredients: [line('a'), line('b')] };

describe('leaving the Recipe Editor asks only after a change', () => {
  it('an untouched form, or one put back as it was, is not changed', () => {
    expect(recipeChanged(start, start)).toBe(false);
    expect(recipeChanged(start, { ...start, howToMarks: [], notes: start.notes ?? '' })).toBe(false);
  });
  it('every field counts', () => {
    const changes: Partial<RecipeForm>[] = [
      { name: 'Soup' },
      { description: 'Warm' },
      { yieldServings: '7' },
      { prepMinutes: '10' },
      { cookMinutes: '15' },
      { categories: ['breakfast'] as unknown as RecipeForm['categories'] },
      { howTo: '1. Boil' },
      { notes: 'Freezes well' },
      { ingredients: [line('a')] },
      { ingredients: [line('a', 2), line('b')] },
      { ingredients: [line('b'), line('a')] },
    ];
    for (const c of changes) expect(recipeChanged(start, { ...start, ...c }), JSON.stringify(c)).toBe(true);
  });
});
