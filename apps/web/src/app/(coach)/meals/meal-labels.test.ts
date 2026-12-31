import { describe, expect, it } from 'vitest';
import { loggedLabel, loggedNote, mealEditHref, mealHref, mealInitial, mealsListHref } from './meal-labels';

describe('loggedLabel', () => {
  it('says "Not logged yet" before any client logs the meal', () => {
    expect(loggedLabel(0)).toBe('Not logged yet');
  });
  it('counts one log as "1 time" and more as "times"', () => {
    expect(loggedLabel(1)).toBe('Logged 1 time');
    expect(loggedLabel(12)).toBe('Logged 12 times');
  });
  it('treats a bad count as none', () => {
    expect(loggedLabel(-1)).toBe('Not logged yet');
    expect(loggedLabel(Number.NaN)).toBe('Not logged yet');
  });
});

describe('mealInitial', () => {
  it('is the first letter, upper case', () => {
    expect(mealInitial('turkey wrap')).toBe('T');
    expect(mealInitial('Éclair')).toBe('É');
  });
  it('skips leading spaces and symbols', () => {
    expect(mealInitial('  "protein" oats')).toBe('P');
    expect(mealInitial('🍳 eggs')).toBe('E');
  });
  it('can be a digit', () => {
    expect(mealInitial('3 egg omelette')).toBe('3');
  });
  it('falls back to "?" when there is no letter', () => {
    expect(mealInitial('')).toBe('?');
    expect(mealInitial('🍳')).toBe('?');
  });
});

describe('mealsListHref', () => {
  it('keeps the search text', () => {
    expect(mealsListHref('lentil soup')).toBe('/nutrition/recipes?q=lentil%20soup');
    expect(mealsListHref('  oats & milk ')).toBe('/nutrition/recipes?q=oats%20%26%20milk');
  });
  it('is the plain list with no search', () => {
    expect(mealsListHref('')).toBe('/nutrition/recipes');
    expect(mealsListHref('   ')).toBe('/nutrition/recipes');
    expect(mealsListHref(null)).toBe('/nutrition/recipes');
  });
});

describe('loggedNote', () => {
  it('leaves the line out before any client logs the meal', () => {
    expect(loggedNote(0)).toBeNull();
    expect(loggedNote(Number.NaN)).toBeNull();
    expect(loggedNote(3)).toBe('Logged 3 times');
  });
});

describe('mealHref / mealEditHref', () => {
  it('keep the search', () => {
    expect(mealHref('m1', '')).toBe('/meals/m1');
    expect(mealHref('m1', ' oat bar ')).toBe('/meals/m1?q=oat%20bar');
    expect(mealEditHref('m1', null)).toBe('/meals/m1/edit');
    expect(mealEditHref('m1', 'oat')).toBe('/meals/m1/edit?q=oat');
  });
});
