import type { CoachMeal } from '@caltracker/shared';
import { describe, expect, it, vi } from 'vitest';
import type { RecipeItem } from '../../lib/recipes-logic';

// The list's recipe card, called as a function (no renderer). Roomy card, MJ 30 Dec 2026 (drawing A).
let fontScale = 1;
vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, useWindowDimensions: () => ({ fontScale }), Image: 'Image', Pressable: 'Pressable', Text: 'Text', View: 'View',
}));
vi.mock('@/components/ui/card', () => ({ Card: 'Card' }));
vi.mock('@/components/forms/form-icons', () => ({ ClockIcon: 'ClockIcon' }));
vi.mock('@/components/ui/painter-style', () => ({ softCornerImage: () => 'soft' }));
vi.mock('./category-chips', () => import('./category-chips'));
vi.mock('./food-type', () => ({ font: (w: number, size: number) => ({ w, size }) }));
vi.mock('./icons', () => ({ PlateIcon: 'PlateIcon', StarIcon: 'StarIcon' }));
vi.mock('@/lib/use-large-text', () => import('../../lib/use-large-text'));
vi.mock('@/lib/large-text', () => import('../../lib/large-text'));
vi.mock('@/lib/recipes-logic', () => import('../../lib/recipes-logic'));
vi.mock('@/theme/theme', () => ({ palette: { card: 'card', divider: 'divider', fill: 'fill', text: 'text', text2: 'text2' }, pressedOpacity: 0.75 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));

const { MealRecipeRow, RecipeRow, RECIPE_CARD_TEXT_MAX } = await import('./recipe-row');

type El = { type: unknown; props: { testID?: string; variant?: string; accent?: boolean; children?: unknown; numberOfLines?: number; maxFontSizeMultiplier?: number; onPress?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    if (typeof el.type === 'function') walk((el.type as (p: unknown) => unknown)(el.props), out);
    else {
      out.push(el);
      walk(el.props.children, out);
    }
  }
  return out;
};
const text = (n: unknown): string =>
  Array.isArray(n) ? n.map(text).join('') : typeof n === 'string' || typeof n === 'number' ? String(n) : n && typeof n === 'object' && 'props' in n ? text((n as El).props.children) : '';

const recipe = {
  id: 'r1', name: 'Mexican Lean Turkey Tacos', categories: ['lunch'], prepMinutes: 10, cookMinutes: 15, photo: null,
  perServing: { calories: 546, protein: 50.4, carbs: 40, fat: 20 }, sharedAt: null,
} as unknown as RecipeItem;
const draw = (over: Partial<RecipeItem> = {}) =>
  walk(RecipeRow({ recipe: { ...recipe, ...over }, photoUrl: undefined, seenAt: null, starred: false, onOpen: () => undefined, onStar: () => undefined }));

describe('recipe card in the list', () => {
  it('is the kit card with the accent line, and keeps the card and star buttons apart', () => {
    fontScale = 1;
    const els = draw();
    expect(els.find((e) => e.type === 'Card')?.props).toMatchObject({ variant: 'l1', accent: true });
    expect(els.filter((e) => e.type === 'Pressable').map((e) => e.props.testID)).toEqual(['recipe-r1', 'recipe-star-r1']);
  });

  it('shows the same words, with a clock before the times and a two-line name', () => {
    fontScale = 1;
    const els = draw();
    const words = els.filter((e) => e.type === 'Text').map((e) => text(e));
    expect(words).toEqual(['Mexican Lean Turkey Tacos', expect.stringContaining('per serving'), expect.stringContaining('Cook'), 'Lunch']);
    expect(els.filter((e) => e.type === 'ClockIcon')).toHaveLength(1);
    expect(els.find((e) => e.type === 'Text')?.props.numberOfLines).toBe(2);
  });

  it('draws no clock and no tag row when there are no times or tags', () => {
    fontScale = 1;
    const els = draw({ prepMinutes: null, cookMinutes: null, categories: [] });
    expect(els.filter((e) => e.type === 'ClockIcon')).toHaveLength(0);
    expect(els.filter((e) => e.type === 'Text')).toHaveLength(2);
    expect(els.some((e) => e.props.testID === 'recipe-divider-r1')).toBe(false);
  });

  it('at large text: full name, no clock, and every word stops growing at the same size', () => {
    fontScale = 3.1;
    const els = draw();
    const texts = els.filter((e) => e.type === 'Text');
    expect(texts[0]?.props.numberOfLines).toBeUndefined();
    expect(els.filter((e) => e.type === 'ClockIcon')).toHaveLength(0);
    expect(texts.map((e) => e.props.maxFontSizeMultiplier)).toEqual(texts.map(() => RECIPE_CARD_TEXT_MAX));
  });
});

const meal = { id: 'm1', name: 'Protein oats', photo: null, macros: { calories: 450, protein: 35, carbs: null, fat: null } } as unknown as CoachMeal;
const drawMeal = (over: Partial<CoachMeal> = {}, fresh = false) => walk(MealRecipeRow({ meal: { ...meal, ...over }, photoUrl: undefined, fresh, onOpen: () => undefined }));

describe('quick recipe (coach Meal) in the same list', () => {
  it('is on the same roomy card, with one press target and no star', () => {
    fontScale = 1;
    const els = drawMeal();
    expect(els.find((e) => e.type === 'Card')?.props).toMatchObject({ variant: 'l1', accent: true, testID: 'recipe-card-m1' });
    expect(els.filter((e) => e.type === 'Pressable').map((e) => e.props.testID)).toEqual(['coach-meal-Protein oats']);
  });

  it('shows only the numbers the coach typed, and "Just shared" when new', () => {
    fontScale = 1;
    const words = (els: El[]) => els.filter((e) => e.type === 'Text').map((e) => text(e));
    expect(words(drawMeal({}, true))).toEqual(['Protein oats', expect.stringContaining('450'), 'Just shared']);
    expect(words(drawMeal({ macros: { calories: null, protein: null, carbs: null, fat: null } }))).toEqual(['Protein oats']);
  });

  it('stops growing at the same text size as a recipe', () => {
    fontScale = 3.1;
    const texts = drawMeal({}, true).filter((e) => e.type === 'Text');
    expect(texts[0]?.props.numberOfLines).toBeUndefined();
    expect(texts.map((e) => e.props.maxFontSizeMultiplier)).toEqual(texts.map(() => RECIPE_CARD_TEXT_MAX));
  });
});
