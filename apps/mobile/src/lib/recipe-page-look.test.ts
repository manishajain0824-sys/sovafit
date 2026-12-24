import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Recipe page, painter look (MJ's yes 24 Dec 2026; picture: feedback/2026-12-24-recipe-page-look/drawing-v1).
// Look only: the words, numbers, order and test ids of the page stay.
const page = readFileSync(join(__dirname, '..', 'app', '(app)', 'recipes', '[id].tsx'), 'utf8');
const count = (re: RegExp) => (page.match(re) ?? []).length;

describe('the recipe page in the painter look', () => {
  it('has one hero card, holding the name, who made it, the tags and the times', () => {
    expect(count(/variant="hero"/g)).toBe(1);
    const hero = page.slice(page.indexOf('testID="recipe-hero"'), page.indexOf('</Card>', page.indexOf('testID="recipe-hero"')));
    for (const part of ['testID="recipe-name"', 'makesLine(', '<CategoryChips', 'testID="recipe-times"']) expect(hero).toContain(part);
  });
  it('puts "How many servings?" on an accent row with the soft wash', () => {
    expect(page).toMatch(/<Card variant="row" testID="recipe-servings-card" style=\{\[styles\.servRow, \{ backgroundImage: accentWashImage\(scheme\) \}\]\}/);
  });
  it('shows the calories in a card and protein, carbs and fat as tiles', () => {
    expect(page).toMatch(/<Card\s+variant="l1"\s+testID="recipe-kcal-card"/);
    expect(page).toMatch(/<Card\s+key=\{label\}\s+variant="tile"/);
  });
  it('gives the ingredients and the steps a card each, under their labels', () => {
    expect(page).toMatch(/Ingredients\s*<\/Text>\s*<Card variant="l1"/);
    expect(page).toMatch(/How to make it\s*<\/Text>\s*<Card variant="l1"/);
    expect(page).toContain('styles.stepDot');
  });
  it('keeps the Notes card as approved and drops the old flat cards', () => {
    expect(page).toContain('<Card variant="l1" accent');
    expect(page).not.toContain('lift()');
    expect(page).not.toContain('styles.card,');
  });
  it('keeps every test id the flows use', () => {
    for (const id of ['recipe-back', 'recipe-star', 'recipe-name', 'recipe-description', 'recipe-times', 'recipe-serving-line', 'recipe-less', 'recipe-servings', 'recipe-more', 'recipe-kcal', 'recipe-macro-', 'recipe-total-line', 'recipe-ingredients', 'recipe-how-to', 'recipe-notes', 'recipe-edit', 'recipe-log'])
      expect(page).toContain(id);
  });
});
