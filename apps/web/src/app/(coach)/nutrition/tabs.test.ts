import { describe, expect, it } from 'vitest';
import nextConfig from '../../../../next.config';
import { NUTRITION_TABS, nutritionTabFor } from './tabs';

describe('Nutrition tabs', () => {
  it('lists Recipes and Meal plans, with no Meals tab', () => {
    expect(NUTRITION_TABS.map((t) => [t.label, t.href])).toEqual([
      ['Recipes', '/nutrition/recipes'],
      ['Meal plans', '/nutrition/plans'],
    ]);
  });
  it('maps a path to its tab, detail pages included (quick recipe pages under /meals are Recipes)', () => {
    expect(nutritionTabFor('/meals')).toBe('recipes');
    expect(nutritionTabFor('/meals/abc/edit')).toBe('recipes');
    expect(nutritionTabFor('/nutrition/recipes')).toBe('recipes');
    expect(nutritionTabFor('/nutrition/recipes/new')).toBe('recipes');
    expect(nutritionTabFor('/nutrition/plans')).toBe('plans');
    expect(nutritionTabFor('/nutrition')).toBeNull();
    expect(nutritionTabFor('/mealsx')).toBeNull();
    expect(nutritionTabFor('/home')).toBeNull();
  });
  it('sends the old Meals list to the recipe list, and only that page', async () => {
    const moved = (await nextConfig.redirects?.())?.filter((r) => r.source.startsWith('/meals'));
    expect(moved).toEqual([{ source: '/meals', destination: '/nutrition/recipes', permanent: false }]);
  });
});
