import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecipeItem } from '../../lib/recipes-logic';

// The recipe page, called as a function (no renderer). Luis, 29 Dec 2026 (drawing-v10): hero card, one nutrition card,
// one "Servings to prepare" card, ingredients, "Log 1 serving" with "Log a different amount". What a recipe does not
// have (tags, times, notes, steps) leaves that line or card out, nothing else moves.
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
let params: { id: string } = { id: 'r1' };
const logged: unknown[] = [];
const pushed: unknown[] = [];
let count: number | null = null;
let savedServings: number | null = null;
const addToList = vi.fn<(servings: number) => Promise<{ ingredients: number } | { error: string }>>();
vi.mock('react-native', () => ({
  StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Platform: { OS: 'ios', isPad: false },
  useWindowDimensions: () => ({ fontScale, width: 390 }), ActivityIndicator: 'ActivityIndicator', Image: 'Image', Pressable: 'Pressable', Text: 'Text', View: 'View',
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'k' }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push: (to: unknown) => void pushed.push(to), dismissAll: () => undefined }), useLocalSearchParams: () => params }));
// The shopping list: what is saved, the badge's count and the add are the shared hooks (tested with the list).
vi.mock('@/lib/use-shopping-count', () => ({ useShoppingCount: () => count, useRecipeOnList: () => ({ savedServings, add: addToList }) }));
vi.mock('@/components/food/shopping-list-button', () => import('./shopping-list-button'));
vi.mock('@/components/food/recipe-shopping-button', () => import('./recipe-shopping-button'));
vi.mock('@/components/food/undo-toast', () => ({ UndoToast: 'UndoToast' }));
vi.mock('./plan-parts', () => ({ CheckIcon: 'CheckIcon' }));
vi.mock('@/components/food/add-to-card', () => ({ AddToCard: 'AddToCard' }));
vi.mock('@/components/food/category-chips', () => import('./category-chips'));
vi.mock('@/components/food/food-input', () => ({ FoodInput: 'FoodInput' }));
vi.mock('./food-type', () => ({ font: (w: number, size: number) => ({ w, size }), foodText: { title: {}, muted: {}, overline: {} }, runFont: (_r: unknown, size: number) => ({ size }) }));
vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
vi.mock('@/components/food/food-type', () => import('./food-type'));
let shareOn = false;
let sourceLine: string | null = null;
vi.mock('@/lib/use-new-stickers', () => ({ useCommunityRecipes: () => shareOn }));
vi.mock('@/lib/use-source-line', () => ({ useSourceLine: (id: string | null) => (id ? sourceLine : null) }));
vi.mock('@/components/coach/icons', () => ({ PeopleIcon: 'PeopleIcon' }));
vi.mock('@/components/food/recipe-tag', () => ({ RecipeTag: 'RecipeTag' }));
let sharing: { row: unknown; sheet: unknown; toast: unknown };
vi.mock('@/components/food/recipe-sharing', () => ({ useRecipeSharing: () => sharing }));
vi.mock('./icons', () => ({ StarIcon: 'StarIcon', ClockIcon: 'ClockIcon', PersonIcon: 'PersonIcon', CartIcon: 'CartIcon', ListTicksIcon: 'ListTicksIcon' }));
vi.mock('@/components/food/icons', () => import('./icons'));
vi.mock('@/components/food/cook-servings', () => import('./cook-servings'));
vi.mock('@/components/food/recipe-nutrition-card', () => import('./recipe-nutrition-card'));
vi.mock('@/components/ui/icons', () => ({ ChevronIcon: 'ChevronIcon' }));
vi.mock('@/components/food/recipe-amount-sheet', () => ({ RecipeAmountSheet: 'RecipeAmountSheet' }));
vi.mock('@/components/ui/painter-recipe', () => import('../ui/painter-recipe'));
vi.mock('@/components/ui', () => ({ Button: 'Button', Card: 'Card', ErrorText: 'ErrorText', Screen: 'Screen', TextButton: 'TextButton' }));
vi.mock('@/components/ui/painter-style', () => ({ accentWashImage: () => 'wash' }));
vi.mock('@/components/ui/nav-buttons', () => ({ BackButton: 'BackButton', RoundButton: 'RoundButton' }));
vi.mock('@/lib/add-food-flow', () => ({ addFoodToDayWithRetry: (_deps: unknown, type: string, _day: string, item: { quantity: number; servingLabel: string }) => { logged.push([type, item.quantity, item.servingLabel]); return Promise.resolve('m1'); } }));
vi.mock('@/lib/log-notifications', () => ({ tapHaptic: () => undefined })); // main's light touch buzz after Add (batch join)
vi.mock('@/lib/food-items-api', () => ({ FoodCallError: class extends Error {}, addFoodToMeal: () => undefined, fetchMealRefs: () => undefined }));
vi.mock('@/lib/numeric-keyboard', () => ({ numericInputProps: () => ({}) }));
vi.mock('@/lib/recipes-api', () => ({ fetchRecipeIngredients: () => Promise.resolve([]), recipePhotoUrls: () => Promise.resolve({}) }));
vi.mock('@/lib/large-text', () => import('../../lib/large-text'));
vi.mock('@/lib/recipes-logic', () => import('../../lib/recipes-logic'));
vi.mock('@/lib/use-recipes', () => ({ useRecipes: () => ({ recipes: [recipe], favourites: new Set<string>(), status: 'ready', reload: () => undefined, toggleStar: () => undefined }) }));
vi.mock('@/lib/session', () => ({ useSession: () => ({ session: { user: { id: 'me' } }, workspace: { workspaceId: 'w' } }) }));
vi.mock('@/lib/use-food', () => ({ useFood: () => null }));
vi.mock('@/theme/theme', () => ({ palette: { divider: 'divider', copperText: 'accentWords', accentText: 'accentWords', controlEdge: 'controlEdge', text: 'text', text2: 'text2', card: 'card', line: 'line', fill: 'fill' }, pressedOpacity: 0.75, radius: { card: 20 }, contentMaxWidth: 600, elevatedFill: 'w', mealCardShadow: 'x', mealTileEdge: 'e' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light', restyled: true, lift: () => ({}) }) }));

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

type Press = { onPress: () => void };
const find = (els: El[], id: string) => els.find((e) => e.props.testID === id);
const words = (els: El[], id: string) => text(find(els, id)).replace(/\u00A0/g, ' ');
const styleOf = (els: El[], id: string) => flat(find(els, id)!.props.style);
const footer = () => walk((page().find((e) => e.type === 'Screen')!.props as unknown as { footer: unknown }).footer);
const propsOf = <T,>(type: string) => page().find((e) => e.type === type)!.props as unknown as T;
type Sheet = { visible: boolean; onClose: () => void; onLog: (servings: number) => void; onDismiss: () => void };
type Meal = { visible: boolean; onPick: (m: string) => void };
/** The page's state slot of the ingredients (today, then ingredients). */
const INGREDIENTS = 1;

describe('the recipe page', () => {
  beforeEach(() => {
    slots = [];
    recipe = full;
    sharing = { row: null, sheet: null, toast: null };
    shareOn = false;
    sourceLine = null;
    fontScale = 1;
    params = { id: 'r1' };
    logged.length = 0;
    pushed.length = 0;
    count = null;
    savedServings = null;
    addToList.mockReset().mockResolvedValue({ ingredients: 8 });
  });

  it('once recipes can be shared, a coach recipe carries the "Coach" tag instead of "From coach"', () => {
    recipe = { ...full, ownerRole: 'coach' };
    expect(text(page().find((e) => e.props.testID === 'recipe-hero'))).toContain('From your coach');
    shareOn = true;
    slots = [];
    const els = page();
    expect(els.filter((e) => e.type === 'RecipeTag')).toHaveLength(1);
    expect(text(els.find((e) => e.props.testID === 'recipe-hero'))).not.toContain('From your coach');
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

  it('at the largest text the stepper goes under the servings words and its signs stay whole', () => {
    const at = (scale: number) => {
      fontScale = scale;
      slots = [];
      const els = page();
      fontScale = 1;
      const card = find(els, 'recipe-cook-servings')!;
      const signs = walk(card.props.children).filter((e) => e.type === 'Text' && ['−', '+'].includes(text(e)));
      return { card: flat(card.props.style), caps: signs.map((g) => (g.props as { maxFontSizeMultiplier?: number }).maxFontSizeMultiplier) };
    };
    expect(at(1).card.flexDirection).not.toBe('column');
    const large = at(3.1);
    expect(large.card).toMatchObject({ flexDirection: 'column', alignItems: 'flex-start' });
    expect(large.caps).toEqual([1.4, 1.4]);
  });

  it('a full recipe of mine: hero with tags and time, one nutrition card, the servings card, steps, notes and Edit recipe', () => {
    const els = page();
    expect(ids(els)).toEqual(expect.arrayContaining(['recipe-hero', 'recipe-name', 'recipe-category-breakfast', 'recipe-times', 'recipe-kcal-card', 'recipe-macro-protein', 'recipe-macro-carbs', 'recipe-macro-fat', 'recipe-cook-servings', 'recipe-serving-line', 'recipe-how-to', 'recipe-notes', 'recipe-edit']));
    expect(words(els, 'recipe-from')).toBe('Your recipe');
    // Top to bottom as drawn: hero, nutrition, servings.
    const order = ids(els);
    expect(order.indexOf('recipe-hero')).toBeLessThan(order.indexOf('recipe-kcal-card'));
    expect(order.indexOf('recipe-kcal-card')).toBeLessThan(order.indexOf('recipe-cook-servings'));
    // The two old cards and the total line are gone.
    for (const gone of ['recipe-servings-card', 'recipe-servings', 'recipe-total-line']) expect(order).not.toContain(gone);
    expect(text(els)).not.toContain('in total');
    expect(text(els)).not.toContain('Servings to cook');
    expect(text(els)).not.toContain('How many servings?');
  });

  it('the hero: name, one total time and what it makes on one line', () => {
    const els = page();
    expect(words(els, 'recipe-times')).toBe('8 min');
    expect(words(els, 'recipe-hero')).toContain('Makes 2 servings');
    expect(styleOf(els, 'recipe-hero')).toMatchObject({ paddingLeft: 20, borderRadius: 22 });
  });

  it('bold and italic words in a step are the size of the step text (16)', () => {
    const how = els16(page());
    expect(how.plain).toBe(16);
    expect(how.runs.length).toBeGreaterThan(0);
    for (const size of how.runs) expect(size).toBe(16);
  });

  it('the nutrition card is per 1 serving: kcal, then grams and share of calories for each macro, with its own bar', () => {
    const els = page();
    expect((find(els, 'recipe-kcal')!.props as { accessibilityLabel?: string }).accessibilityLabel).toBe('284 kilocalories');
    expect(words(els, 'recipe-kcal')).toBe('284 kcal');
    expect(words(els, 'recipe-kcal-card')).toContain('Per serving');
    // 9×4, 45×4, 8×9 = 36, 180, 72 of 288.
    for (const [key, label, grams, share] of [['protein', 'Protein', '9 g', '13%'], ['carbs', 'Carbs', '45 g', '62%'], ['fat', 'Fat', '8 g', '25%']] as const) {
      expect(words(els, `recipe-macro-${key}`)).toContain(label);
      expect(words(els, `recipe-macro-${key}`)).toContain(grams);
      expect(words(els, `recipe-share-${key}`)).toBe(share);
      expect(styleOf(els, `recipe-bar-${key}`).width).toBe(share);
    }
  });

  it('the servings stepper never changes the nutrition card', () => {
    const before = words(page(), 'recipe-kcal-card');
    (find(page(), 'recipe-cook-more')!.props as Press).onPress();
    expect(words(page(), 'recipe-cook-number')).toBe('3');
    expect(words(page(), 'recipe-kcal-card')).toBe(before);
  });

  it('the servings card says what 1 serving weighs and starts at what the recipe makes', () => {
    const els = page();
    expect(words(els, 'recipe-cook-servings')).toContain('Servings to prepare');
    expect(words(els, 'recipe-serving-line')).toBe('1 serving is 164 g');
    expect(words(els, 'recipe-cook-number')).toBe('2');
  });

  it('the star is the same round button as Back, the pills are one style with a hairline, and Edit recipe is bold accent words without an underline', () => {
    const els = page();
    expect(find(els, 'recipe-star')!.type).toBe('RoundButton');
    expect(styleOf(els, 'recipe-category-breakfast')).toMatchObject({ borderWidth: 1, borderColor: 'divider', minHeight: 27 });
    const edit = find(els, 'recipe-edit')!;
    expect(edit.type).toBe('Pressable');
    const w = walk(edit.props.children)[0];
    expect(text(w)).toBe('Edit recipe');
    expect(flat(w.props.style)).toMatchObject({ w: 800, size: 15, color: 'accentWords' });
    expect(flat(w.props.style).textDecorationLine).toBeUndefined();
  });

  it('the spacing of the picture: everything 12 apart, labels 16 after what is above and 8 over their card', () => {
    const els = page();
    const column = find(els, 'recipe-page')!;
    expect(flat(column.props.style).gap).toBe(12);
    const inside = ids(walk(column.props.children));
    expect(inside).toEqual(expect.arrayContaining(['recipe-back', 'recipe-hero', 'recipe-kcal-card', 'recipe-cook-servings', 'recipe-how-to', 'recipe-notes', 'recipe-edit']));
    expect(styleOf(els, 'recipe-how-to')).toMatchObject({ gap: 8, marginTop: 4 });
  });

  it('every card starts its words at the same left edge (20)', () => {
    slots = [];
    page();
    slots[INGREDIENTS] = [{ id: 'i1', name: 'Bread', brand: null, grams: 60 }];
    const els = page();
    for (const id of ['recipe-hero', 'recipe-kcal-card', 'recipe-cook-servings', 'recipe-ingredients-card', 'recipe-steps-card', 'recipe-notes']) expect(styleOf(els, id).paddingLeft, id).toBe(20);
  });

  it('Edit recipe: 44 tall to tap', () => {
    const edit = find(page(), 'recipe-edit')!;
    const style = flat((edit.props.style as (s: { pressed: boolean }) => unknown)({ pressed: false }));
    expect(style).toMatchObject({ minHeight: 44 });
  });

  it('no tags, no times, no notes, no steps: those lines and cards are absent, the rest stays', () => {
    recipe = { ...full, categories: [], prepMinutes: null, cookMinutes: null, notes: null, howTo: '', howToMarks: [] };
    const got = ids(page());
    for (const id of ['recipe-category-breakfast', 'recipe-times', 'recipe-notes', 'recipe-how-to']) expect(got).not.toContain(id);
    expect(got).toEqual(expect.arrayContaining(['recipe-hero', 'recipe-name', 'recipe-cook-servings', 'recipe-kcal-card', 'recipe-macro-fat', 'recipe-edit']));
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
    expect(words(els, 'recipe-from')).toBe('From your coach');
    expect(words(els, 'recipe-hero')).not.toContain('Your recipe');
    expect(ids(els)).not.toContain('recipe-edit');
  });

  it('ingredients show in their card once loaded, and not before, under "Ingredients for N"', () => {
    expect(ids(page())).not.toContain('recipe-ingredients');
    slots[INGREDIENTS] = [{ id: 'i1', name: 'Bread', brand: null, grams: 60 }];
    const els = page();
    expect(ids(els)).toContain('recipe-ingredients');
    expect(words(els, 'recipe-ingredients-title')).toBe('Ingredients for 2');
  });

  describe('logging', () => {
    it('the foot is the link "Log a different amount" over "Log 1 serving"', () => {
      const els = footer();
      expect(ids(els)).toEqual(expect.arrayContaining(['recipe-log-other', 'recipe-log']));
      expect(ids(els).indexOf('recipe-log-other')).toBeLessThan(ids(els).indexOf('recipe-log'));
      expect(words(els, 'recipe-log-other')).toBe('Log a different amount');
      expect(find(els, 'recipe-log')!.props.title).toBe('Log 1 serving');
    });

    it('at large text the link ends the page and the foot is the one-line button alone', () => {
      fontScale = 2;
      try {
        expect(ids(footer())).toContain('recipe-log');
        expect(ids(footer())).not.toContain('recipe-log-other');
        expect((find(footer(), 'recipe-log')!.props as { oneLine?: boolean }).oneLine).toBe(true);
        const scroll = ids(page()).filter((id) => id === 'recipe-log-other');
        expect(scroll).toHaveLength(1);
        (find(page(), 'recipe-log-other')!.props as unknown as Press).onPress();
        expect(propsOf<Sheet>('RecipeAmountSheet').visible).toBe(true);
      } finally {
        fontScale = 1;
      }
    });

    it('at large text "Edit recipe" and the link below it keep the normal gap', () => {
      fontScale = 2;
      try {
        for (const id of ['recipe-edit', 'recipe-log-other']) {
          const style = find(page(), id)!.props.style as (s: { pressed: boolean }) => unknown;
          expect(flat(style({ pressed: false }))).toMatchObject({ marginTop: 0, marginBottom: 0 });
        }
      } finally {
        fontScale = 1;
      }
    });

    it('at ordinary text the link is not repeated in the page', () => {
      expect(ids(page())).not.toContain('recipe-log-other');
    });

    it('"Log 1 serving" logs exactly 1, whatever the servings to prepare', () => {
      (find(page(), 'recipe-cook-more')!.props as Press).onPress();
      expect(find(footer(), 'recipe-log')!.props.title).toBe('Log 1 serving');
      (find(footer(), 'recipe-log')!.props as unknown as Press).onPress();
      const card = propsOf<Meal>('AddToCard');
      expect(card.visible).toBe(true);
      card.onPick('Lunch');
      expect(logged).toEqual([['Lunch', 1, '1 serving']]);
    });

    it('a different amount: the picker, then the meal once the picker has gone, logs that amount', () => {
      (find(footer(), 'recipe-log-other')!.props as unknown as Press).onPress();
      expect(propsOf<Sheet>('RecipeAmountSheet').visible).toBe(true);
      propsOf<Sheet>('RecipeAmountSheet').onLog(2.5);
      expect(propsOf<Sheet>('RecipeAmountSheet').visible).toBe(false);
      // Two sheets can't swap at once on iPhone: the meal card waits for the picker to leave.
      expect(propsOf<Meal>('AddToCard').visible).toBe(false);
      propsOf<Sheet>('RecipeAmountSheet').onDismiss();
      expect(propsOf<Meal>('AddToCard').visible).toBe(true);
      propsOf<Meal>('AddToCard').onPick('Dinner');
      expect(logged).toEqual([['Dinner', 2.5, '1 serving']]);
    });

    it('closing the picker logs nothing and opens nothing', () => {
      (find(footer(), 'recipe-log-other')!.props as unknown as Press).onPress();
      propsOf<Sheet>('RecipeAmountSheet').onClose();
      propsOf<Sheet>('RecipeAmountSheet').onDismiss();
      expect(propsOf<Sheet>('RecipeAmountSheet').visible).toBe(false);
      expect(propsOf<Meal>('AddToCard').visible).toBe(false);
      expect(logged).toEqual([]);
    });
  });

  // The ingredient amounts follow the stepper in the one servings card.
  describe('Servings to prepare', () => {
    const rows = [{ id: 'i1', name: 'Penne pasta, dry', brand: null, grams: 80 }, { id: 'i2', name: 'Chicken breast', brand: null, grams: 200 }];
    const withIngredients = (r: RecipeItem = full) => { recipe = r; slots = []; page(); slots[INGREDIENTS] = rows; };
    const press = (id: string) => { (find(page(), id)!.props as Press).onPress(); };
    const amounts = () => walk(find(page(), 'recipe-ingredients')!.props.children).filter((e) => e.type === 'Text' && /^\d.* g$/.test(text(e)));
    const cooked = { ...full, yieldServings: 2, cookedWeightG: 730 };

    it('opens at what the recipe makes, above the ingredients, with the saved amounts', () => {
      withIngredients(cooked);
      const els = page();
      const order = ids(els);
      expect(order.indexOf('recipe-cook-servings')).toBeGreaterThan(-1);
      expect(order.indexOf('recipe-cook-servings')).toBeLessThan(order.indexOf('recipe-ingredients'));
      expect(words(els, 'recipe-cook-number')).toBe('2');
      expect(amounts().map(text)).toEqual(['80 g', '200 g']);
    });

    it('+ scales every amount (accent colour), and says what the amounts are for', () => {
      withIngredients(cooked);
      press('recipe-cook-more'); press('recipe-cook-more'); press('recipe-cook-more'); press('recipe-cook-more');
      const els = page();
      expect(words(els, 'recipe-cook-number')).toBe('6');
      expect(words(els, 'recipe-ingredients-title')).toBe('Ingredients for 6');
      expect(amounts().map(text)).toEqual(['240 g', '600 g']);
      for (const a of amounts()) expect(flat(a.props.style).color).toBe('accentWords');
    });

    it('at 1 the - button and at 100 the + button are announced as disabled', () => {
      withIngredients({ ...cooked, yieldServings: 1 });
      const state = (id: string) => (find(page(), id)!.props as { accessibilityState?: { disabled?: boolean } }).accessibilityState?.disabled;
      expect(state('recipe-cook-less')).toBe(true);
      expect(state('recipe-cook-more')).toBe(false);
      for (let i = 0; i < 120; i++) press('recipe-cook-more');
      expect(state('recipe-cook-more')).toBe(true);
      expect(state('recipe-cook-less')).toBe(false);
    });

    it('at large text the servings card stacks its words over the stepper', () => {
      fontScale = 2;
      withIngredients(cooked);
      press('recipe-cook-more'); press('recipe-cook-more');
      const els = page();
      expect(styleOf(els, 'recipe-cook-servings').flexDirection).toBe('column');
    });

    it('− stops at 1 and + at 100', () => {
      withIngredients({ ...cooked, yieldServings: 1 });
      press('recipe-cook-less');
      expect(words(page(), 'recipe-cook-number')).toBe('1');
      for (let i = 0; i < 120; i++) press('recipe-cook-more');
      expect(words(page(), 'recipe-cook-number')).toBe('100');
    });

    it('the number is back at what the recipe makes when the page opens again', () => {
      withIngredients(cooked);
      press('recipe-cook-more');
      slots = []; // a new visit is a new page: nothing carried over
      page(); slots[INGREDIENTS] = rows;
      expect(words(page(), 'recipe-cook-number')).toBe('2');
    });
  });

  // Shopping PR 5 (drawing-v10, phones 1 and 2). "Add to meal prep" stays hidden until it works (Luis, 29 Dec).
  describe('the shopping list', () => {
    type Toasted = { message: string | null; action: string; link: boolean; onUndo: () => void; onHide: () => void };
    const toast = () => footer().find((e) => e.type === 'UndoToast')!.props as unknown as Toasted;
    const tap = async () => {
      (find(page(), 'recipe-shopping-add')!.props as Press).onPress();
      await new Promise((r) => setTimeout(r, 0));
    };
    const label = () => words(page(), 'recipe-shopping-add');
    const six = { ...full, yieldServings: 6 };

    it('the header has the list button with its count, before the star, and it opens the list', () => {
      count = 8;
      const els = page();
      const order = ids(els);
      expect(order.indexOf('recipe-shopping-list')).toBeGreaterThan(order.indexOf('recipe-back'));
      expect(order.indexOf('recipe-shopping-list')).toBeLessThan(order.indexOf('recipe-star'));
      expect(words(els, 'recipe-shopping-list-badge')).toBe('8');
      (find(els, 'recipe-shopping-list')!.props as Press).onPress();
      expect(pushed).toEqual(['/meal-plan/shopping']);
    });

    it('one full-width "Add to shopping list" between the servings card and the ingredients; no meal prep button', () => {
      slots = [];
      page();
      slots[INGREDIENTS] = [{ id: 'i1', name: 'Bread', brand: null, grams: 60 }];
      const els = page();
      const order = ids(els);
      expect(order.indexOf('recipe-shopping-add')).toBeGreaterThan(order.indexOf('recipe-cook-servings'));
      expect(order.indexOf('recipe-shopping-add')).toBeLessThan(order.indexOf('recipe-ingredients'));
      expect(label()).toBe('Add to shopping list');
      expect(walk(find(els, 'recipe-shopping-add')).some((e) => e.type === 'CartIcon')).toBe(true);
      expect(text(els)).not.toContain('meal prep');
      expect(toast().message).toBeNull();
    });

    it('adds at the servings to prepare, says how many ingredients, and "See list" opens the list', async () => {
      recipe = six;
      await tap();
      expect(addToList).toHaveBeenCalledWith(6);
      expect(toast()).toMatchObject({ message: '8 ingredients added for 6 servings', action: 'See list', link: true });
      // The toast takes the place of "Log a different amount" (drawn); "Log 1 serving" stays.
      expect(ids(footer())).not.toContain('recipe-log-other');
      expect(ids(footer())).toContain('recipe-log');
      toast().onUndo();
      expect(pushed).toEqual(['/meal-plan/shopping']);
      expect(toast().message).toBeNull();
      expect(ids(footer())).toContain('recipe-log-other');
    });

    it('the toast goes by itself and the link comes back', async () => {
      await tap();
      toast().onHide();
      expect(toast().message).toBeNull();
      expect(ids(footer())).toContain('recipe-log-other');
    });

    it('on the list at these servings: "On your list" with a tick, and a tap opens the list without adding', async () => {
      recipe = six;
      savedServings = 6;
      expect(label()).toBe('On your list');
      expect(walk(find(page(), 'recipe-shopping-add')).some((e) => e.type === 'CheckIcon')).toBe(true);
      await tap();
      expect(addToList).not.toHaveBeenCalled();
      expect(pushed).toEqual(['/meal-plan/shopping']);
    });

    it('the stepper changed: "Add to shopping list" again, which adds the new amount', async () => {
      recipe = six;
      savedServings = 6;
      (find(page(), 'recipe-cook-more')!.props as Press).onPress();
      expect(label()).toBe('Add to shopping list');
      await tap();
      expect(addToList).toHaveBeenCalledWith(7);
    });

    it('a failure is shown under the button, which stays "Add to shopping list"; the next try clears it', async () => {
      addToList.mockResolvedValueOnce({ error: 'No signal. Try again when you are back online.' });
      await tap();
      expect(words(page(), 'recipe-shopping-error')).toBe('No signal. Try again when you are back online.');
      expect(label()).toBe('Add to shopping list');
      expect(toast().message).toBeNull();
      await tap();
      expect(ids(page())).not.toContain('recipe-shopping-error');
    });

    it('two quick taps add once; the button is off while it saves', () => {
      addToList.mockReturnValue(new Promise(() => {}));
      const press = (find(page(), 'recipe-shopping-add')!.props as Press).onPress;
      press();
      press();
      expect(addToList).toHaveBeenCalledTimes(1);
      expect((find(page(), 'recipe-shopping-add')!.props as { disabled?: boolean }).disabled).toBe(true);
    });

    it('the words wrap and the button grows at large text (no fixed height, one line)', () => {
      const button = find(page(), 'recipe-shopping-add')!;
      const box = flat((button.props.style as (s: { pressed: boolean }) => unknown)({ pressed: false }));
      expect(box).toMatchObject({ minHeight: 50, justifyContent: 'flex-start', paddingLeft: 14 });
      expect(box.height).toBeUndefined();
    });
  });
});

function els16(els: El[]): { plain: unknown; runs: unknown[] } {
  const how = els.find((e) => e.props.testID === 'recipe-how-to')!;
  const texts = walk(how.props.children).filter((e) => e.type === 'Text');
  const step = texts.find((e) => Array.isArray(e.props.children) && text(e).startsWith('Toast'))!;
  const runs = (step.props.children as unknown[]).filter((c): c is El => !!c && typeof c === 'object' && 'props' in c);
  return { plain: flat(step.props.style).size, runs: runs.map((r) => flat(r.props.style).size) };
}
