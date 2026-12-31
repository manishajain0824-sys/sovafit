import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { keepGroupsTogether } from './large-text';
import { gramsText, kcalNumber, macroTileText, servingLine } from './recipes-logic';

// Small text faults on the recipe page (28 Dec 2026): numbers of a thousand or more printed without their comma, and
// words breaking inside the word at accessibility text sizes. The phone tests have no renderer: the wiring part reads the
// screens' source, as the other large-text tests do.
const src = (...parts: string[]) => readFileSync(join(__dirname, '..', ...parts), 'utf8');
const NBSP = '\u00A0';

describe('printed numbers carry their thousands comma', () => {
  it('the headline: "1,197", as the unit beside it says kcal', () => {
    expect(kcalNumber(1197)).toBe('1,197');
    expect(kcalNumber(119999)).toBe('119,999');
  });
  it('small numbers and the empty state read as before', () => {
    expect(kcalNumber(349)).toBe('349');
    expect(kcalNumber(0)).toBe('0');
    expect(kcalNumber(undefined)).toBe('—');
    expect(macroTileText(undefined)).toBe('—');
    expect(macroTileText(42.6)).toBe('42.6 g');
    expect(gramsText(150.4)).toBe('150 g');
    expect(servingLine(349)).toBe('1 serving is 349\u00A0g');
  });
  it('a tile, an ingredient and the serving line', () => {
    expect(macroTileText(19949.8)).toBe('19,949.8 g');
    expect(gramsText(1500)).toBe('1,500 g');
    expect(servingLine(1250)).toBe('1 serving is 1,250\u00A0g');
  });
  it('the recipe page prints through these, and the box someone types in keeps exactly what was typed', () => {
    const card = src('components', 'food', 'recipe-nutrition-card.tsx');
    expect(card).toContain('{kcalNumber(kcal)}');
    expect(card).toContain('{macroTileText(grams[key])}');
    const sheet = src('components', 'food', 'recipe-amount-sheet.tsx');
    expect(sheet).toContain('kcalNumber(shown?.kcal)');
    expect(sheet).toContain('macroTileText(shown?.protein)');
    const page = src('app', '(app)', 'recipes', '[id].tsx');
    // An ingredient's amount prints through cookAmountLine, which uses gramsText (checked in recipes-logic.test.ts).
    expect(page).toContain('{amountLine.text}');
    expect(page).toContain('cookAmountLine(i.grams, cook, recipe.yieldServings)');
    for (const file of [page, card, sheet]) {
      expect(file).not.toMatch(/\$\{shown\.kcal\} kcal/);
      expect(file).not.toMatch(/Math\.round\(i\.grams\)\} g/);
    }
    const box = sheet.slice(sheet.indexOf('testID="recipe-servings"') - 400, sheet.indexOf('testID="recipe-servings"') + 400);
    expect(box).toContain('value={value}');
    expect(box).not.toMatch(/groupThousands|kcalNumber|gramsText/);
  });
});

describe('the servings box on the recipe page', () => {
  it('selects its number when tapped, so typing replaces it (never "12.252")', () => {
    const sheet = src('components', 'food', 'recipe-amount-sheet.tsx');
    const at = sheet.indexOf('testID="recipe-servings"');
    const box = sheet.slice(at, sheet.indexOf('/>', at));
    expect(box).toContain('value={value}');
    expect(box).toMatch(/\n\s+selectTextOnFocus\n/);
  });
});

describe('keepGroupsTogether', () => {
  it('a letter stays with its number and unit; the line may break only at the dots', () => {
    expect(keepGroupsTogether('P 16 g · C 88 g · F 3 g')).toBe(`P${NBSP}16${NBSP}g · C${NBSP}88${NBSP}g · F${NBSP}3${NBSP}g`);
    expect(keepGroupsTogether('450 kcal')).toBe(`450${NBSP}kcal`);
  });
});

describe('the recipe page at accessibility text sizes', () => {
  const page = src('app', '(app)', 'recipes', '[id].tsx');
  it('works out "large" once, from the text scale', () => {
    expect(page).toContain('const large = isLargeText(fontScale);');
  });
  const servingsCard = src('components', 'food', 'cook-servings.tsx');
  const nutrition = src('components', 'food', 'recipe-nutrition-card.tsx');
  const sheet = src('components', 'food', 'recipe-amount-sheet.tsx');
  it('"Servings to prepare" and "How many servings?" go above their steppers', () => {
    expect(servingsCard).toContain('style={[styles.row, look.servings, stackWhenLarge(large)]}');
    expect(servingsCard).toContain('<View style={[styles.flex, stackedFill(large)]}>');
    expect(sheet).toMatch(/testID="recipe-servings-card" style=\{\[styles\.row, \{ backgroundImage: accentWashImage\(scheme\) \}, stackWhenLarge\(large\)\]\}/);
    expect(sheet).toContain('<View style={[styles.flex, stackedFill(large)]}>');
  });
  it('protein, carbs and fat go one under the other, each number on one line', () => {
    expect(nutrition).toContain('<View style={[styles.macros, stackWhenLarge(large)]}>');
    expect(nutrition).toContain('style={[styles.macro, stackedFill(large)]}');
    expect(nutrition).toMatch(/styles\.num\]\} \{\.\.\.numberFit\(large\)\}>\s*\{macroTileText\(grams\[key\]\)\}/);
  });
  it('an ingredient name gets the full line, its grams under it', () => {
    expect(page).toContain('<View style={[styles.ingRow, stackWhenLarge(large), large && styles.ingStacked]}>');
    expect(page).toContain('<Text style={[font(500, 14), styles.flex, stackedFill(large)]}>');
    expect(page).toContain('breakLongWords(i.brand ? `${i.name} (${i.brand})` : i.name, fontScale)');
  });
  it('the row styles themselves are untouched, so normal text keeps its look', () => {
    expect(nutrition).toContain("macros: { flexDirection: 'row', gap: 16, marginTop: 11 },");
    expect(nutrition).toContain('macro: { flex: 1 },');
    expect(servingsCard).toContain('row: { gap: 12 },');
    expect(sheet).toContain('row: { gap: 12, padding: 14, paddingLeft: 20 },');
    expect(page).toMatch(/ingRow: \{\s*minHeight: 44,\s*flexDirection: 'row',\s*alignItems: 'center',\s*gap: 12,\s*paddingVertical: 12,\s*\}/);
  });
});
