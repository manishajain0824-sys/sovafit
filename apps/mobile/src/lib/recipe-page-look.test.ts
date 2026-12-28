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
  // Fable look, 27 Dec 2026: at the largest text the name broke inside words ("Sunda / y / vegeta / ble").
  it('fits the recipe name to its card: the widest word is measured and the name shrinks to keep it whole', () => {
    const hero = page.slice(page.indexOf('testID="recipe-hero"'), page.indexOf('</Card>', page.indexOf('testID="recipe-hero"')));
    expect(hero).toMatch(/testID="recipe-name-measure"/);
    expect(hero).toMatch(/nameWords\(recipe\.name\)\.join\('\\n'\)/);
    expect(page).toMatch(/nameFit\(/);
    // The measuring copy is never read out and never takes a tap.
    const measure = hero.slice(hero.indexOf('styles.nameMeasure'), hero.indexOf('testID="recipe-name"'));
    for (const part of ['accessibilityElementsHidden', 'importantForAccessibility="no-hide-descendants"', 'pointerEvents="none"']) expect(measure).toContain(part);
  });
  it('grows the step circle with the text, so the number is never cut', () => {
    expect(page).toMatch(/style=\{\[styles\.stepDot, stepDotSize\(fontScale\)\]\}/);
    expect(page).toMatch(/maxFontSizeMultiplier=\{STEP_NUMBER_MAX_SCALE\}/);
  });
  it('puts the number above its step at large text: list, row and text all take the stacked layout together', () => {
    expect(page).toMatch(/const stacked = stepLayout\(fontScale\);/);
    expect(page).toMatch(/<Card variant="l1" style=\{\[styles\.steps, stacked\?\.list\]\}>/);
    expect(page).toMatch(/<View key=\{i\} style=\{\[styles\.stepRow, stacked\?\.row\]\}>/);
    expect(page).toMatch(/<Text style=\{\[font\(500, 16\), styles\.stepText, stacked\?\.text\]\}>/);
    // As drawn at the normal size: still a row with the 12 gap and the text filling it.
    expect(page).toContain("stepRow: { flexDirection: 'row', gap: 12 },");
    expect(page).toContain('stepText: { flex: 1, lineHeight: 22, paddingTop: 2 },');
  });
});
