import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LONG_WORD_LETTERS, breakLongWords, keepUnitTogether } from './large-text';

// Long words and units on the recipe page at large text (28 Dec 2026). The phone tests have no renderer: the wiring part
// reads the screens' source, as the other large-text tests do.
const src = (...parts: string[]) => readFileSync(join(__dirname, '..', ...parts), 'utf8');
const SHY = '\u00AD';
const NBSP = '\u00A0';

describe('breakLongWords', () => {
  it('leaves every word alone below twice the text size (the same string comes back)', () => {
    const step = 'Unbelievably straightforward: brown the vegetables.';
    for (const scale of [0.85, 1, 1.35, 1.5, 1.64, 1.99, Number.NaN]) expect(breakLongWords(step, scale)).toBe(step);
  });
  it('leaves ordinary cooking words alone at the largest size (under 12 letters they fit a line)', () => {
    expect(LONG_WORD_LETTERS).toBe(12);
    const step = 'Meanwhile refrigerate everything, seasoning generously with vegetables.';
    expect(breakLongWords(step, 3.1)).toBe(step);
  });
  it('gives a word of 12 letters or more places to break with a hyphen, never a stub at either end', () => {
    expect(breakLongWords('Unbelievably', 3.1)).toBe(`Un${SHY}be${SHY}lie${SHY}vably`);
    expect(breakLongWords('straightforward:', 3.1)).toBe(`straightfor${SHY}ward:`);
    expect(breakLongWords('Add the straightforward bit.', 2)).toBe(`Add the straightfor${SHY}ward bit.`);
    for (const word of ['Unbelievably', 'straightforward', 'Worcestershire', 'refrigerated.', 'Mediterranean']) {
      for (const part of breakLongWords(word, 3.1).split(SHY)) expect(part.replace(/[^A-Za-z]/g, '').length).toBeGreaterThanOrEqual(2);
      expect(breakLongWords(word, 3.1).split(SHY).at(-1)!.replace(/[^A-Za-z]/g, '').length).toBeGreaterThanOrEqual(3);
    }
  });
  it('changes nothing but the break places: the letters read the same', () => {
    const step = 'Unbelievably straightforward: 250 g of Worcestershire-glazed vegetables (see https://example.test/averyveryverylongaddress).';
    expect(breakLongWords(step, 3.1).split(SHY).join('')).toBe(step);
  });
});

describe('keepUnitTogether', () => {
  it('keeps a number with its unit, and lets the line break anywhere else', () => {
    expect(keepUnitTogether('1 serving is 13 g')).toBe(`1 serving is 13${NBSP}g`);
    expect(keepUnitTogether('1 serving is 349 g')).toBe(`1 serving is 349${NBSP}g`);
    expect(keepUnitTogether('2 servings')).toBe('2 servings');
  });
});

describe('the recipe page at large text', () => {
  const own = src('app', '(app)', 'recipes', '[id].tsx');
  it('a very long word in a step breaks with a hyphen at the largest sizes', () => {
    expect(own.match(/breakLongWords\(r\.text, fontScale\)/g)).toHaveLength(2);
    expect(own).toContain('{breakLongWords(recipe.notes, fontScale)}');
  });
  it('own recipe: "13 g" stays in one piece under "Servings to prepare" and in the amount picker', () => {
    expect(own).toContain('<PrepareServings gramsPerServing={recipe.gramsPerServing}');
    expect(src('components', 'food', 'cook-servings.tsx')).toContain('{keepUnitTogether(servingLine(gramsPerServing))}');
    expect(src('components', 'food', 'recipe-amount-sheet.tsx')).toContain('{keepUnitTogether(servingLine(recipe.gramsPerServing))}');
  });
});
