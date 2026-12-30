import { describe, expect, it } from 'vitest';
import { NO_RECIPE_FILTERS, categoryFilterPills, filterByCategories, showRecipesLabel, toggleFilterCategory, type RecipeCategory } from '../../src';

const item = (name: string, ...categories: RecipeCategory[]) => ({ name, categories });
const all = [item('soup', 'dinner', 'vegan', 'soup'), item('chicken', 'dinner', 'chicken'), item('oats', 'breakfast', 'vegetarian'), item('quick recipe')];
const names = (...picked: RecipeCategory[]) => filterByCategories(all, picked.reduce(toggleFilterCategory, NO_RECIPE_FILTERS)).map((r) => r.name);

describe("the coach list's category filters", () => {
  it('shows everything with nothing picked, quick recipes too', () => {
    expect(names()).toEqual(['soup', 'chicken', 'oats', 'quick recipe']);
  });
  it('drops a quick recipe (it has no categories) while anything is picked', () => {
    expect(names('dinner')).toEqual(['soup', 'chicken']);
  });
  it('combines the groups as the client Filters sheet does', () => {
    expect(names('dinner', 'chicken')).toEqual(['chicken']);
    expect(names('breakfast', 'dinner')).toEqual(['soup', 'chicken', 'oats']);
    expect(names('vegetarian')).toEqual(['soup', 'oats']);
    expect(names('vegetarian', 'vegan')).toEqual(['soup']);
  });
  it("lists the pills in the sheet's order: meal, diet, protein source, dish type", () => {
    const picked = (['soup', 'chicken', 'vegan', 'dinner'] as const).reduce(toggleFilterCategory, NO_RECIPE_FILTERS);
    expect(categoryFilterPills(picked).map((p) => p.label)).toEqual(['Dinner', 'Vegan', 'Chicken', 'Soup']);
    expect(categoryFilterPills(picked).map((p) => p.key)).toEqual(['meal:dinner', 'diet:vegan', 'protein:chicken', 'dish:soup']);
  });
  it('says how many the sheet would show', () => {
    expect(showRecipesLabel(1)).toBe('Show 1 recipe');
    expect(showRecipesLabel(0)).toBe('Show 0 recipes');
  });
});
