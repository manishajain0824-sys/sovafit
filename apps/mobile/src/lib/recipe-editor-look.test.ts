import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Recipe Editor, step 2 (picture: feedback/2026-12-24-recipe-editor). Fable look, 27 Dec 2026.
const src = readFileSync(join(__dirname, '..', 'components', 'food', 'recipe-ingredients.tsx'), 'utf8');

describe('the Recipe Editor ingredient rows and Nutrition card', () => {
  it('the "Per serving / Total" switch hugs its words beside the heading (it had collapsed to a sliver)', () => {
    const card = src.slice(src.indexOf('export function RecipeNutritionCard'));
    expect(card).toMatch(/<Segment\s+hug\s+testID="recipe-nutrition-view"/);
    expect(card).toContain("{ value: 'serving', label: 'Per serving' }");
    expect(card).toContain("{ value: 'total', label: 'Total' }");
  });
  it('every unit box gets one width worked out from the units on the page, so a unit shows whole', () => {
    expect(src).toMatch(/unitBoxWidth\(lines\.map\(\(l\) => servingDisplay\(l\.servingLabel\)\), fontScale\)/);
    expect(src).toMatch(/styles\.unit, \{ width: unitWidth \}/);
    expect(src).not.toMatch(/unit: \{ width: 62/);
    expect(src).toMatch(/maxFontSizeMultiplier=\{UNIT_LABEL_MAX_SCALE\}/);
  });
});
