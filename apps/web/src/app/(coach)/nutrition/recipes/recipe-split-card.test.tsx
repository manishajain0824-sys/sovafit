import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecipeSplitCard } from './recipe-split-card';

// Coach web recipe page, Nutrition tab (approved 31 Dec: feedback/2026-12-31-recipe-nutrition-card).

const split = { protein: { percent: 36, grams: 51, kcal: 0 }, carbs: { percent: 35, grams: 49, kcal: 0 }, fat: { percent: 29, grams: 18, kcal: 0 } };
const card = (view: 'serving' | 'recipe', servings = 2) => renderToStaticMarkup(<RecipeSplitCard view={view} servings={servings} kcal={1092} split={split} />);

describe('where the calories come from', () => {
  it('has the title and the calories on one row, and three columns with the share and grams', () => {
    const out = card('serving');
    expect(out).toContain('Where the calories come from');
    expect(out).toContain('1,092');
    expect(out).toContain('aria-label="Protein 36%, carbs 35%, fat 29%"');
    for (const [name, pct, grams] of [['Protein', 36, 51], ['Carbs', 35, 49], ['Fat', 29, 18]] as const)
      expect(out).toMatch(new RegExp(`<dt[^>]*><i[^>]*></i>${name}</dt><dd[^>]*>${pct}<small>%</small></dd><dd[^>]*>${grams} g</dd>`));
  });

  it('says how it was worked out, with the serving count on the whole recipe', () => {
    expect(card('serving')).toContain('>Worked out from the ingredients<');
    expect(card('recipe')).toContain('>2 servings, worked out from the ingredients<');
    expect(card('recipe', 1)).toContain('>1 serving, worked out from the ingredients<');
  });

  it('the page: the serving switch has two short labels and no loose hint', () => {
    const view = readFileSync(join(__dirname, 'recipe-view.tsx'), 'utf8');
    expect(view).toContain("label: 'Whole recipe' }");
    expect(view).not.toContain('Whole recipe ·');
    expect(view).not.toContain('>Worked out from the ingredients<');
  });

  it('drops a column to the next line at large text, never drawing one over another', () => {
    const css = readFileSync(join(__dirname, '../nutrition.module.css'), 'utf8');
    expect(css).toContain('.splitColumns { display: flex; flex-wrap: wrap;');
    expect(css).toContain('.splitColumns > div { flex: 1 1 5rem; min-width: max-content;');
  });
});
