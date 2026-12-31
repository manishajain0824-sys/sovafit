import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecipeItem } from '../../lib/recipes-logic';

// The recipe page, called as a function (no renderer). Painter look, MJ 24 Dec 2026: what the picture does not draw
// (no tags, no times, no notes, no steps; a coach recipe) leaves that line or card out, nothing else moves.
let slots: unknown[] = [];
let slot = 0;
const next = (init: () => unknown): number => {
  if (slot >= slots.length) slots.push(init());
  return slot++;
};
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useState: (v: unknown) => {
    const n = next(() => (typeof v === 'function' ? (v as () => unknown)() : v));
    return [slots[n], (to: unknown) => void (slots[n] = to)];
  },
  useRef: (v: unknown) => slots[next(() => ({ current: v }))],
  useEffect: () => undefined,
}));
let recipe: RecipeItem;
let fontScale = 1;
vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Platform: { OS: 'ios', isPad: false },
  useWindowDimensions: () => ({ fontScale }), ActivityIndicator: 'ActivityIndicator', Image: 'Image', Pressable: 'Pressable', Text: 'Text', View: 'View',
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'k' }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push: () => undefined, dismissAll: () => undefined }), useLocalSearchParams: () => ({ id: 'r1' }) }));
vi.mock('@/components/food/add-to-card', () => ({ AddToCard: 'AddToCard' }));
vi.mock('@/components/food/category-chips', () => import('./category-chips'));
vi.mock('@/components/food/food-input', () => ({ FoodInput: 'FoodInput' }));
vi.mock('./food-type', () => ({ font: (w: number, size: number) => ({ w, size }), foodText: { title: {}, muted: {}, overline: {} }, runFont: (_r: unknown, size: number) => ({ size }) }));
vi.mock('@/components/food/food-type', () => import('./food-type'));
vi.mock('@/components/food/icons', () => ({ StarIcon: 'StarIcon' }));
let shareOn = false;
let sourceLine: string | null = null;
vi.mock('@/lib/use-new-stickers', () => ({ useCommunityRecipes: () => shareOn }));
vi.mock('@/lib/use-source-line', () => ({ useSourceLine: (id: string | null) => (id ? sourceLine : null) }));
vi.mock('@/components/coach/icons', () => ({ PeopleIcon: 'PeopleIcon' }));
vi.mock('@/components/food/recipe-tag', () => ({ RecipeTag: 'RecipeTag' }));
let sharing: { row: unknown; sheet: unknown; toast: unknown };
vi.mock('@/components/food/recipe-sharing', () => ({ useRecipeSharing: () => sharing }));
vi.mock('@/components/ui', () => ({ Button: 'Button', Card: 'Card', ErrorText: 'ErrorText', Screen: 'Screen', TextButton: 'TextButton' }));
vi.mock('@/components/ui/painter-style', () => ({ accentWashImage: () => 'wash' }));
vi.mock('@/components/ui/nav-buttons', () => ({ BackButton: 'BackButton', RoundButton: 'RoundButton' }));
vi.mock('@/lib/add-food-flow', () => ({ addFoodToDayWithRetry: () => undefined }));
vi.mock('@/lib/log-notifications', () => ({ tapHaptic: () => undefined })); // main's light touch buzz after Add (batch join)
vi.mock('@/lib/food-items-api', () => ({ FoodCallError: class extends Error {}, addFoodToMeal: () => undefined, fetchMealRefs: () => undefined }));
vi.mock('@/lib/numeric-keyboard', () => ({ numericInputProps: () => ({}) }));
vi.mock('@/lib/recipes-api', () => ({ fetchRecipeIngredients: () => Promise.resolve([]), recipePhotoUrls: () => Promise.resolve({}) }));
vi.mock('@/lib/large-text', () => import('../../lib/large-text'));
vi.mock('@/lib/recipes-logic', () => import('../../lib/recipes-logic'));
vi.mock('@/lib/use-recipes', () => ({ useRecipes: () => ({ recipes: [recipe], favourites: new Set<string>(), status: 'ready', reload: () => undefined, toggleStar: () => undefined }) }));
vi.mock('@/lib/session', () => ({ useSession: () => ({ session: { user: { id: 'me' } }, workspace: { workspaceId: 'w' } }) }));
vi.mock('@/lib/use-food', () => ({ useFood: () => null }));
vi.mock('@/theme/theme', () => ({ palette: { divider: 'divider', copperText: 'accentWords', text: 'text' }, pressedOpacity: 0.75, radius: { card: 20 } }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));

const { default: RecipeDetailScreen } = await import('../../app/(app)/recipes/[id]');

type El = { type: unknown; props: { testID?: string; variant?: string; title?: string; children?: unknown; style?: unknown; categories?: unknown[] } };
/** Every element of the page; function components (the tag chips) are called, so what they draw is in the list too. */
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
const page = () => {
  slot = 0;
  return walk(RecipeDetailScreen());
};
const ids = (els: El[]) => els.map((e) => e.props.testID).filter(Boolean);
const flat = (s: unknown): Record<string, unknown> => Object.assign({}, ...([s].flat(3).filter(Boolean) as object[])) as Record<string, unknown>;

const full: RecipeItem = {
  id: 'r1', name: 'Banana toast', ownerRole: 'client', ownerId: 'me', versionId: 'v1', yieldServings: 2, gramsPerServing: 164,
  perServing: { kcal: 284, protein: 9, carbs: 45, fat: 8, fiber: 5 }, howTo: 'Toast the bread.\nSlice the banana.', howToMarks: [{ from: 0, to: 5, style: 'b' }],
  notes: 'Best warm.', description: null, cookedWeightG: null, categories: ['breakfast'] as RecipeItem['categories'], prepMinutes: 5, cookMinutes: 3, photo: null,
  updatedAt: '2026-12-24T00:00:00Z', sharedAt: null,
};

describe('the recipe page', () => {
  beforeEach(() => {
    slots = [];
    recipe = full;
    sharing = { row: null, sheet: null, toast: null };
    shareOn = false;
    sourceLine = null;
  });

  it('once recipes can be shared, a coach recipe carries the "Coach" tag instead of "From coach"', () => {
    recipe = { ...full, ownerRole: 'coach' };
    expect(text(page().find((e) => e.props.testID === 'recipe-hero'))).toContain('From coach');
    shareOn = true;
    slots = [];
    const els = page();
    expect(els.filter((e) => e.type === 'RecipeTag')).toHaveLength(1);
    expect(text(els.find((e) => e.props.testID === 'recipe-hero'))).not.toContain('From coach');
  });

  it('a copy I saved says who it came from', () => {
    sourceLine = 'Shared by Alex P.';
    expect(ids(page())).not.toContain('recipe-source');
    shareOn = true;
    slots = [];
    const els = page();
    expect(text(els.find((e) => e.props.testID === 'recipe-source'))).toBe('Shared by Alex P.');
    expect(els.filter((e) => e.type === 'RecipeTag')).toHaveLength(0);
  });

  it('at the largest text the servings words take a whole line, the stepper wraps under them, and its signs stay whole', () => {
    const at = (scale: number) => {
      fontScale = scale;
      slots = [];
      const els = page();
      fontScale = 1;
      const card = els.find((e) => e.props.testID === 'recipe-servings-card')!;
      const glyphs = walk(card.props.children).filter((e) => e.type === 'Text' && ['−', '+'].includes(text(e)));
      return { words: flat(walk(card.props.children)[0].props.style), caps: glyphs.map((g) => (g.props as { maxFontSizeMultiplier?: number }).maxFontSizeMultiplier) };
    };
    expect(at(1).words).toMatchObject({ flex: 1 });
    expect(at(1).words.flexBasis).toBeUndefined();
    const large = at(3.1);
    expect(large.words).toMatchObject({ flexBasis: '100%' });
    expect(large.caps).toEqual([1.35, 1.35]);
  });

  it('a full recipe of mine: hero with tags and times, servings row, tiles, steps, notes and Edit recipe', () => {
    const els = page();
    expect(ids(els)).toEqual(expect.arrayContaining(['recipe-hero', 'recipe-name', 'recipe-category-breakfast', 'recipe-times', 'recipe-servings-card', 'recipe-kcal-card', 'recipe-macro-protein', 'recipe-macro-carbs', 'recipe-macro-fat', 'recipe-how-to', 'recipe-notes', 'recipe-edit']));
    expect(els.filter((e) => e.props.variant === 'hero')).toHaveLength(1);
    expect(text(els.find((e) => e.props.testID === 'recipe-hero'))).toContain('Mine');
  });

  it('bold and italic words in a step are the size of the step text (16)', () => {
    const how = els16(page());
    expect(how.plain).toBe(16);
    expect(how.runs.length).toBeGreaterThan(0);
    for (const size of how.runs) expect(size).toBe(16);
  });

  it('the picture numbers: number 14 from each stepper button, macro numbers 19, servings row padded 14 with 18 on the line side', () => {
    const els = page();
    const row = flat(els.find((e) => e.props.testID === 'recipe-servings-card')!.props.style);
    expect([row.padding, row.paddingLeft]).toEqual([14, 18]);
    // "1" is about 13 px wide: a 44 px box between the buttons leaves the picture's 14 px on each side (no extra gap).
    const box = els.find((e) => e.props.testID === 'recipe-servings')!.props as { wrapStyle?: unknown };
    expect(flat(box.wrapStyle).width).toBe(44);
    const less = els.findIndex((e) => e.props.testID === 'recipe-less');
    const stepper = els.slice(0, less).reverse().find((e) => e.type === 'View')!;
    expect(flat(stepper.props.style).gap).toBeUndefined();
    const tile = els.find((e) => e.props.testID === 'recipe-macro-protein')!;
    expect(flat(walk(tile.props.children)[0].props.style).size).toBe(19);
  });

  it('the star is the same round button as Back, the pills have a hairline, and Edit recipe is bold accent words without an underline (approved drawing)', () => {
    recipe = full;
    const els = page();
    expect(els.find((e) => e.props.testID === 'recipe-star')!.type).toBe('RoundButton');
    const hero = els.find((e) => e.props.testID === 'recipe-hero')!;
    const mine = walk(hero.props.children).find((e) => e.type === 'View' && text(e) === 'Mine')!;
    expect(flat(mine.props.style)).toMatchObject({ borderWidth: 1, borderColor: 'divider' });
    expect(flat(els.find((e) => e.props.testID === 'recipe-category-breakfast')!.props.style)).toMatchObject({ borderWidth: 1, borderColor: 'divider' });
    const edit = els.find((e) => e.props.testID === 'recipe-edit')!;
    expect(edit.type).toBe('Pressable');
    const words = walk(edit.props.children)[0];
    expect(text(words)).toBe('Edit recipe');
    expect(flat(words.props.style)).toMatchObject({ w: 800, size: 15, color: 'accentWords' });
    expect(flat(words.props.style).textDecorationLine).toBeUndefined();
  });

  // Fable look 1 (24 Dec 2026), measured against the drawing's own numbers (drawing-v1/g.py).
  it('the spacing of the picture: everything 14 apart, labels 18 after what is above and 8 over their card, the total line 10 under the tiles', () => {
    const els = page();
    const column = els.find((e) => e.props.testID === 'recipe-page')!;
    expect(flat(column.props.style).gap).toBe(14);
    // The whole page is in that one column, so the screen's own 24 gap never shows between its cards.
    const inside = ids(walk(column.props.children));
    expect(inside).toEqual(expect.arrayContaining(['recipe-back', 'recipe-hero', 'recipe-servings-card', 'recipe-kcal-card', 'recipe-total-line', 'recipe-how-to', 'recipe-notes', 'recipe-edit']));
    // Ingredients (shown once loaded) use the same group style.
    expect(flat(els.find((e) => e.props.testID === 'recipe-how-to')!.props.style)).toMatchObject({ gap: 8, marginTop: 4 });
    expect(flat(els.find((e) => e.props.testID === 'recipe-total-line')!.props.style).marginTop).toBe(-4);
    // "Mine" to "Makes 2 servings": 8.
    const hero = els.find((e) => e.props.testID === 'recipe-hero')!;
    const row = walk(hero.props.children).find((e) => e.type === 'View' && text(e).startsWith('MineMakes'))!;
    expect(flat(row.props.style).gap).toBe(8);
  });

  it('Edit recipe: 44 tall to tap, yet its words sit 18 under the card above and 20 over the Log button bar, as drawn', () => {
    const edit = page().find((e) => e.props.testID === 'recipe-edit')!;
    const style = flat((edit.props.style as (s: { pressed: boolean }) => unknown)({ pressed: false }));
    // Words are a 20 line in a 44 box: 12 above and below. 12 - 8 + the column's 14 = 18; 12 - 16 + the screen's 24 = 20.
    expect(style).toMatchObject({ minHeight: 44, marginTop: -8, marginBottom: -16 });
  });

  it('no tags, no times, no notes, no steps: those lines and cards are absent, the rest stays', () => {
    recipe = { ...full, categories: [], prepMinutes: null, cookMinutes: null, notes: null, howTo: '', howToMarks: [] };
    const got = ids(page());
    for (const id of ['recipe-category-breakfast', 'recipe-times', 'recipe-notes', 'recipe-how-to']) expect(got).not.toContain(id);
    expect(got).toEqual(expect.arrayContaining(['recipe-hero', 'recipe-name', 'recipe-servings-card', 'recipe-kcal-card', 'recipe-macro-fat', 'recipe-edit']));
  });

  it('sharing: the row is the last thing in the top card, the sheet and the toast are the screen’s', () => {
    sharing = { row: { type: 'View', props: { testID: 'share-row' } }, sheet: { type: 'View', props: { testID: 'share-sheet' } }, toast: 'toast' };
    const els = page();
    const hero = els.find((e) => e.props.testID === 'recipe-hero')!;
    expect(ids(walk(hero.props.children)).at(-1)).toBe('share-row');
    expect(ids(els)).toContain('share-sheet');
    expect((els.find((e) => e.type === 'Screen')!.props as { toast?: unknown }).toast).toBe('toast');
  });

  it('a coach recipe: "From coach", no Mine and no Edit recipe', () => {
    recipe = { ...full, ownerRole: 'coach', ownerId: 'coach', sharedAt: '2026-12-20T00:00:00Z' };
    const els = page();
    const hero = text(els.find((e) => e.props.testID === 'recipe-hero'));
    expect(hero).toContain('From coach');
    expect(hero).not.toContain('Mine');
    expect(ids(els)).not.toContain('recipe-edit');
  });

  it('ingredients show in their card once loaded, and not before', () => {
    expect(ids(page())).not.toContain('recipe-ingredients');
    slots[2] = [{ id: 'i1', name: 'Bread', brand: null, grams: 60 }];
    expect(ids(page())).toContain('recipe-ingredients');
  });
});

function els16(els: El[]): { plain: unknown; runs: unknown[] } {
  const how = els.find((e) => e.props.testID === 'recipe-how-to')!;
  const texts = walk(how.props.children).filter((e) => e.type === 'Text');
  const step = texts.find((e) => Array.isArray(e.props.children) && text(e).startsWith('Toast'))!;
  const runs = (step.props.children as unknown[]).filter((c): c is El => !!c && typeof c === 'object' && 'props' in c);
  return { plain: flat(step.props.style).size, runs: runs.map((r) => flat(r.props.style).size) };
}
