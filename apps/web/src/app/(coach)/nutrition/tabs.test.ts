import { describe, expect, it } from 'vitest';
import { NUTRITION_TABS, nutritionTabFor } from './tabs';

describe('Nutrition tabs', () => {
  it('lists Meals, Recipes and Meal plans in that order, Meals being the existing /meals page', () => {
    expect(NUTRITION_TABS.map((t) => [t.label, t.href])).toEqual([
      ['Meals', '/meals'],
      ['Recipes', '/nutrition/recipes'],
      ['Meal plans', '/nutrition/plans'],
    ]);
  });
  it('maps a path to its tab, detail pages included', () => {
    expect(nutritionTabFor('/meals')).toBe('meals');
    expect(nutritionTabFor('/meals/abc/edit')).toBe('meals');
    expect(nutritionTabFor('/nutrition/recipes')).toBe('recipes');
    expect(nutritionTabFor('/nutrition/recipes/new')).toBe('recipes');
    expect(nutritionTabFor('/nutrition/plans')).toBe('plans');
    expect(nutritionTabFor('/nutrition')).toBeNull();
    expect(nutritionTabFor('/mealsx')).toBeNull();
    expect(nutritionTabFor('/home')).toBeNull();
  });
});
