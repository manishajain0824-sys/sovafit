import { describe, expect, it, vi } from 'vitest';
import { NO_RECIPE_FILTERS, RECIPE_CATEGORY_LABELS } from '@caltracker/shared';
import { FILTER_SECTIONS, filterSectionsFor, tileRows } from './recipe-filter-sections';
import { FILTER_ICONS } from '../components/food/recipe-filter-icons';

// The icons are react-native-svg elements; plain stand-ins are enough to check the keys.
vi.mock('react-native-svg', () => ({ Circle: 'Circle', G: 'G', Path: 'Path' }));

describe('FILTER_SECTIONS', () => {
  it('lists the sections in order with their tiles, Quick picks first', () => {
    expect(FILTER_SECTIONS.map((s) => [s.title, s.tiles.map((t) => t.label)])).toEqual([
      ['Quick picks', ['High protein', 'Under 500 kcal', 'Low carb', '15 min or less', '30 min or less']],
      ['Meal', ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Brunch', 'Pre-workout', 'Post-workout']],
      ['Diet', ['Vegetarian', 'Vegan', 'Keto', 'Gluten-free', 'Dairy-free']],
      ['Protein source', ['Chicken', 'Turkey', 'Beef', 'Fish', 'Eggs', 'Pork', 'Lamb', 'Shrimp & seafood', 'Paneer', 'Tofu & soy', 'Lentils & beans', 'Yogurt & dairy', 'Protein powder', 'Nuts & seeds']],
      ['Dish type', ['Soups', 'Salads', 'Pastas', 'Bowls', 'Wraps', 'Tacos', 'Burgers', 'Pizzas', 'Shakes', 'Desserts', 'Sandwich', 'Curry', 'Stir-fry', 'Rice dishes', 'Oats & porridge', 'Eggs & omelettes', 'Smoothies', 'Baked goods']],
    ]);
    expect(FILTER_SECTIONS.map((s) => s.key)).toEqual(['quick', 'meal', 'diet', 'protein', 'dish']);
    // Quick picks sit in the highlighted box, with no hint text.
    expect(FILTER_SECTIONS.map((s) => [s.boxed ?? false, s.hint])).toEqual([[true, undefined], [false, undefined], [false, undefined], [false, undefined], [false, undefined]]);
  });

  it('has an icon for every tile and none twice', () => {
    const ids = FILTER_SECTIONS.flatMap((s) => s.tiles.map((t) => t.iconKey));
    for (const id of ids) expect(FILTER_ICONS[id], id).toBeDefined();
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(FILTER_ICONS).sort()).toEqual([...ids].sort());
  });

  it('keeps the category labels of the shared list', () => {
    for (const s of FILTER_SECTIONS.filter((x) => x.key !== 'quick' && x.key !== 'dish')) for (const t of s.tiles) expect(t.label).toBe(RECIPE_CATEGORY_LABELS[t.id as keyof typeof RECIPE_CATEGORY_LABELS]);
  });

  it('toggles each tile on and off in its own group', () => {
    for (const s of FILTER_SECTIONS) {
      for (const t of s.tiles) {
        expect(t.on(NO_RECIPE_FILTERS)).toBe(false);
        const on = t.toggle(NO_RECIPE_FILTERS);
        expect(t.on(on), t.id).toBe(true);
        expect(t.toggle(on)).toEqual(NO_RECIPE_FILTERS);
      }
    }
  });
});

describe('filterSectionsFor', () => {
  it('has Meal after Quick picks, and leaves it out when the meal tab fixes the meal', () => {
    expect(filterSectionsFor(false)[1].key).toBe('meal');
    expect(filterSectionsFor(true).map((s) => s.key)).toEqual(['quick', 'diet', 'protein', 'dish']);
  });
});

describe('tileRows', () => {
  it('splits into rows of five', () => {
    expect(tileRows([1, 2, 3, 4, 5, 6, 7])).toEqual([[1, 2, 3, 4, 5], [6, 7]]);
    expect(tileRows([1, 2, 3])).toEqual([[1, 2, 3]]);
    expect(tileRows([])).toEqual([]);
  });
});
