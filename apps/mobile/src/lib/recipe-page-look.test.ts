import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Recipe page as drawn (Luis, 29 Dec 2026; picture: feedback/2026-12-29-shopping-everywhere/drawing-v10).
const src = (...parts: string[]) => readFileSync(join(__dirname, '..', ...parts), 'utf8');
const page = src('app', '(app)', 'recipes', '[id].tsx');
const nutrition = src('components', 'food', 'recipe-nutrition-card.tsx');
const servings = src('components', 'food', 'cook-servings.tsx');
const sheet = src('components', 'food', 'recipe-amount-sheet.tsx');
const count = (re: RegExp) => (page.match(re) ?? []).length;

describe('the recipe page as drawn', () => {
  it('has one hero card, holding who it is from, the name, the time, what it makes and the categories', () => {
    expect(count(/style=\{look\.hero\}/g)).toBe(1);
    const hero = page.slice(page.indexOf('testID="recipe-hero"'), page.indexOf('</Card>', page.indexOf('testID="recipe-hero"')));
    for (const part of ['testID="recipe-from"', 'testID="recipe-name"', 'testID="recipe-times"', 'makesLine(', '<CategoryChips']) expect(hero).toContain(part);
  });
  it('has ONE nutrition card and ONE servings card, and nothing of the two old ones', () => {
    expect(count(/<RecipeNutritionCard /g)).toBe(1);
    expect(count(/<PrepareServings /g)).toBe(1);
    expect(nutrition).toMatch(/<Card variant="l1" testID="recipe-kcal-card" style=\{look\.nutrition\}>/);
    expect(servings).toMatch(/<Card variant="row" testID="recipe-cook-servings"/);
    for (const gone of ['How many servings?', 'Servings to cook', 'in total', 'variant="tile"']) expect(page + nutrition).not.toContain(gone);
  });
  it('gives the ingredients and the steps a card each, under their labels', () => {
    expect(page).toMatch(/\{ingredientsTitle\(cook\)\}\s*<\/Text>\s*<Card variant="l1"/);
    expect(page).toMatch(/How to make it\s*<\/Text>\s*<Card variant="l1"/);
    expect(page).toContain('styles.stepDot');
  });
  it('has no hairline over the foot: the page fades out above it', () => {
    expect(page).toContain('footerLine={false}');
    expect(page).toContain('backgroundImage: look.fade');
  });
  it('keeps the Notes card as approved and drops the old flat cards', () => {
    expect(page).toContain('<Card variant="l1" accent');
    expect(page).not.toContain('lift()');
    expect(page).not.toContain('styles.card,');
  });
  it('keeps every test id the flows use', () => {
    const all = page + nutrition + servings + sheet;
    for (const id of ['recipe-back', 'recipe-star', 'recipe-name', 'recipe-description', 'recipe-times', 'recipe-serving-line', 'recipe-less', 'recipe-servings', 'recipe-more', 'recipe-kcal', 'recipe-macro-', 'recipe-cook-less', 'recipe-cook-more', 'recipe-ingredients', 'recipe-how-to', 'recipe-notes', 'recipe-edit', 'recipe-log', 'recipe-log-other', 'recipe-log-amount'])
      expect(all).toContain(id);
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
    expect(page).toMatch(/<Card variant="l1" testID="recipe-steps-card" style=\{\[styles\.steps, stacked\?\.list\]\}>/);
    expect(page).toMatch(/<View key=\{i\} style=\{\[styles\.stepRow, stacked\?\.row\]\}>/);
    expect(page).toMatch(/<Text style=\{\[font\(500, 16\), styles\.stepText, stacked\?\.text\]\}>/);
    // As drawn at the normal size: still a row with the 12 gap and the text filling it.
    expect(page).toContain("stepRow: { flexDirection: 'row', gap: 12 },");
    expect(page).toContain('stepText: { flex: 1, lineHeight: 22, paddingTop: 2 },');
  });
});
