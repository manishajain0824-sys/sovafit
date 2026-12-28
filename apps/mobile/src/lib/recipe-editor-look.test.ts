import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Recipe Editor, step 2 (picture: feedback/2026-12-24-recipe-editor). Fable look, 27 Dec 2026.
const src = readFileSync(join(__dirname, '..', 'components', 'food', 'recipe-ingredients.tsx'), 'utf8');

describe('the Recipe Editor Nutrition card', () => {
  it('the "Per serving / Total" switch hugs its words beside the heading (it had collapsed to a sliver)', () => {
    const card = src.slice(src.indexOf('export function RecipeNutritionCard'));
    expect(card).toMatch(/<Segment\s+hug\s+testID="recipe-nutrition-view"/);
    expect(card).toContain("{ value: 'serving', label: 'Per serving' }");
    expect(card).toContain("{ value: 'total', label: 'Total' }");
  });
});
