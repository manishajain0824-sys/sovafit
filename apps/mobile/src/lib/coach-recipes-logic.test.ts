import { describe, expect, it } from 'vitest';
import type { CoachMeal } from '@caltracker/shared';
import {
  recipeLines,
  recipeMacroTiles,
  recipeSteps,
  recipesCard,
  recipesCountLine,
  recipesEmptyText,
  recipesSearchLabel,
  recipesTitle,
} from './coach-recipes-logic';

const meal = (id: string, updatedAt: string, extra: Partial<CoachMeal> = {}): CoachMeal => ({
  id,
  name: `Meal ${id}`,
  macros: { calories: 450, protein: 35, carbs: 52, fat: 11 },
  ingredients: '',
  howTo: '',
  photo: null,
  updatedAt,
  ...extra,
});

describe('titles', () => {
  it('says Recipes from <coach>, or your coach without a name', () => {
    expect(recipesTitle('Marco')).toBe('Recipes from Marco');
    expect(recipesTitle(null)).toBe('Recipes from your coach');
  });
  it('names the search after the coach', () => {
    expect(recipesSearchLabel('Marco')).toBe('Search Marco’s recipes');
    expect(recipesSearchLabel(null)).toBe('Search your coach’s recipes');
  });
  it('counts recipes', () => {
    expect(recipesCountLine(1)).toBe('1 recipe · tap one to log it');
    expect(recipesCountLine(12)).toBe('12 recipes · tap one to log it');
  });
  it('has an empty line', () => {
    expect(recipesEmptyText('Marco')).toBe('Marco hasn’t shared any recipes yet.');
    expect(recipesEmptyText(null)).toBe('Your coach hasn’t shared any recipes yet.');
  });
});

describe('recipesCard', () => {
  it('is hidden when the coach shares none', () => {
    expect(recipesCard([], 'Marco')).toBeNull();
  });

  it('shows the three newest and See all with the count', () => {
    const card = recipesCard(
      [meal('a', '2026-11-01T00:00:00Z'), meal('b', '2026-11-20T00:00:00Z'), meal('c', '2026-11-10T00:00:00Z'), meal('d', '2026-11-15T00:00:00Z')],
      'Marco',
    );
    expect(card?.title).toBe('Recipes from Marco');
    expect(card?.tiles.map((m) => m.id)).toEqual(['b', 'd', 'c']);
    expect(card?.seeAll).toBe('See all (4)');
    expect(card?.seeAllLabel).toBe('See all 4 recipes from Marco');
  });

  it('shows fewer tiles when there are fewer, with no See all since every recipe already shows (build 13 review)', () => {
    const card = recipesCard([meal('a', '2026-11-01T00:00:00Z')], null);
    expect(card?.tiles).toHaveLength(1);
    expect(card?.seeAll).toBeNull();
    expect(card?.seeAllLabel).toBeNull();
  });

  it('hides See all at exactly three recipes and shows it from four', () => {
    const three = ['a', 'b', 'c'].map((id, i) => meal(id, `2026-11-0${i + 1}T00:00:00Z`));
    expect(recipesCard(three, 'Marco')?.seeAll).toBeNull();
    const four = [...three, meal('d', '2026-11-05T00:00:00Z')];
    expect(recipesCard(four, 'Marco')?.seeAll).toBe('See all (4)');
  });
});

describe('recipe page', () => {
  it('makes one ingredient row per line, skipping blanks', () => {
    expect(recipeLines('60 g rolled oats\n\n  1 scoop whey protein \r\n200 ml milk\n')).toEqual(['60 g rolled oats', '1 scoop whey protein', '200 ml milk']);
    expect(recipeLines('   ')).toEqual([]);
  });

  it('makes one numbered step per line, dropping numbers or bullets the coach typed', () => {
    expect(recipeSteps('1. Cook the oats.\n2) Stir in the protein.\n- Top with berries.\nServe')).toEqual([
      'Cook the oats.',
      'Stir in the protein.',
      'Top with berries.',
      'Serve',
    ]);
  });

  it('keeps a line that only starts with a number amount', () => {
    expect(recipeSteps('200 ml milk in a pan')).toEqual(['200 ml milk in a pan']);
  });

  it('gives four macro tiles, "—" when blank', () => {
    expect(recipeMacroTiles({ calories: 450, protein: 35, carbs: null, fat: 11.5 })).toEqual([
      { key: 'calories', value: '450', unit: 'kcal' },
      { key: 'protein', value: '35 g', unit: 'protein' },
      { key: 'carbs', value: '—', unit: 'carbs' },
      { key: 'fat', value: '11.5 g', unit: 'fat' },
    ]);
  });
});
