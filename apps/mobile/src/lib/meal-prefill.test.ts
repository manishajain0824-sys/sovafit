import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CoachMeal, MealSearchItem } from '@caltracker/shared';
import { copiedLabel, draftFromParams, prefillParams, presetName } from './meal-prefill';

const c1: CoachMeal = {
  id: 'c1',
  name: 'Protein oats',
  macros: { calories: 450, protein: 35, carbs: 52, fat: 11 },
  ingredients: '',
  howTo: '',
  photo: null,
  updatedAt: 't',
};
const now = new Date(2026, 10, 9, 12, 30);

describe('presetName', () => {
  it('fills an empty name', () => {
    expect(presetName('', 'Lunch')).toBe('Lunch');
    expect(presetName('  ', 'Lunch')).toBe('Lunch');
  });
  it('never replaces a typed name', () => {
    expect(presetName('Chicken wrap', 'Lunch')).toBe('Chicken wrap');
    expect(presetName('Lunch', 'Dinner')).toBe('Lunch');
  });
});

describe('draftFromParams', () => {
  it('prefills from a coach meal: today, now, its name, numbers and link', () => {
    expect(draftFromParams({ coachMealId: 'c1' }, [c1], '2026-11-09', now)).toEqual({
      day: '2026-11-09',
      minutes: 12 * 60 + 30,
      name: 'Protein oats',
      macros: c1.macros,
      coachMealId: 'c1',
    });
  });
  it('falls back to an empty form for a coach meal it does not know', () => {
    expect(draftFromParams({ coachMealId: 'gone' }, [c1], '2026-11-09', now)).toEqual({});
    expect(draftFromParams({}, [c1], '2026-11-09', now)).toEqual({});
  });
  it('round-trips an own meal', () => {
    const item: MealSearchItem = {
      key: 'k',
      source: 'own',
      name: 'Chicken & rice',
      macros: { calories: 610, protein: 48.5, carbs: null, fat: 14 },
      coachMealId: null,
      count: 6,
      lastEatenAt: null,
      lastEatenOn: null,
    };
    expect(draftFromParams(prefillParams(item), [], '2026-11-09', now)).toMatchObject({ name: 'Chicken & rice', macros: item.macros, coachMealId: null });
  });
  it('keeps the label numbers, a known 0 too', () => {
    const item: MealSearchItem = { key: 'k', source: 'own', name: 'Bar', macros: { calories: 200, protein: null, carbs: null, fat: null }, label: { sugar: 18, addedSugar: 0 }, coachMealId: null, count: 1, lastEatenAt: null, lastEatenOn: null };
    expect(draftFromParams(prefillParams(item), [], '2026-11-09', now).label).toEqual({ sugar: 18, addedSugar: 0 });
  });
  it('saves the copied label numbers only while the calories and macros are unchanged', () => {
    const macros = { calories: 200, protein: null, carbs: 20, fat: null };
    const copied = { macros, label: { sugar: 18 } };
    expect(copiedLabel(copied, { ...macros })).toEqual({ label: { sugar: 18 } });
    expect(copiedLabel(copied, { ...macros, carbs: 10 })).toEqual({});
    expect(copiedLabel(null, macros)).toEqual({});
  });
  it('an unnamed meal prefills numbers only, never the made-up title as its name', () => {
    const item = { key: 'k', source: 'own' as const, name: 'Lunch', unnamed: true, macros: { calories: 500, protein: null, carbs: null, fat: null }, coachMealId: null, count: 1, lastEatenAt: null, lastEatenOn: null };
    expect(prefillParams(item)).not.toHaveProperty('prefillName');
    expect(draftFromParams(prefillParams(item), [], '2026-11-09', now)).toMatchObject({ name: '', macros: item.macros });
  });
  it('a coach item becomes just its id', () => {
    expect(prefillParams({ key: 'k', source: 'coach', name: 'Protein oats', macros: c1.macros, coachMealId: 'c1', count: 0, lastEatenAt: null, lastEatenOn: null })).toEqual({
      coachMealId: 'c1',
    });
  });
});

describe('New meal wiring (food/meal.tsx): the copied label numbers', () => {
  const src = readFileSync(join(__dirname, '../app/(app)/food/meal.tsx'), 'utf8');
  it('keeps the numbers the screen was opened with, and saves them with the meal', () => {
    expect(src).toContain('setCopied(d.macros && d.label ? { macros: d.macros, label: d.label } : null)');
    const save = src.split('\n').find((l) => l.includes('food.save(before,'));
    expect(save).toContain('...copiedLabel(copied, parsed.macros)');
  });
});
