import { beforeEach, describe, expect, it, vi } from 'vitest';

// The small card of the Shared list (drawing v3), called as a function (no renderer).
let large = false;
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Image: 'Image', Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('react-native-svg', () => ({ default: 'Svg' }));
vi.mock('@/lib/use-large-text', () => ({ useLargeText: () => large }));
vi.mock('@/lib/shared-recipes-logic', () => ({ recipeThumbCategory: (c: string[]) => c[0] ?? null }));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));
vi.mock('@/components/ui/card', () => ({ Card: 'Card' }));
vi.mock('@/components/ui/painter-style', () => ({ softCornerImage: () => '' }));
vi.mock('./food-type', () => ({ font: () => ({}) }));
vi.mock('./icons', () => ({ PlateIcon: 'PlateIcon', StarIcon: 'StarIcon' }));
vi.mock('./recipe-filter-icons', () => ({ FILTER_ICONS: { chicken: { viewBox: '0 0 24 24', node: null } } }));
vi.mock('./recipe-row', () => ({ RECIPE_CARD_TEXT_MAX: 2.5 }));
vi.mock('./recipe-tag', () => ({ RecipeTag: 'RecipeTag' }));

const { SharedRecipeCard } = await import('./shared-recipe-card');

type El = { type: unknown; props: Record<string, unknown> };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    const el = n as El;
    out.push(el);
    walk(el.props.children, out);
  }
  return out;
};
const card = (over: Partial<Parameters<typeof SharedRecipeCard>[0]> = {}) =>
  walk(SharedRecipeCard({ name: 'Burrito Bowl', meta: '520 kcal · 42 g protein', categories: ['chicken'], photoUrl: undefined, hasPhoto: false, tag: { kind: 'member', label: 'Alex P.' }, onOpen: () => undefined, testID: 'c', ...over }));
const has = (els: El[], type: string) => els.some((e) => e.type === type);
const says = (els: El[], words: string) => els.some((e) => e.props.children === words);

beforeEach(() => {
  large = false;
});

describe('the small shared recipe card', () => {
  it('draws the category picture, and the plate when there is none', () => {
    expect(has(card(), 'Svg')).toBe(true);
    expect(has(card({ categories: [] }), 'PlateIcon')).toBe(true);
  });

  it('drops the picture at large text, so the name has the whole width', () => {
    large = true;
    const els = card();
    expect(has(els, 'Svg') || has(els, 'PlateIcon') || has(els, 'Image')).toBe(false);
    expect(says(els, 'Burrito Bowl')).toBe(true);
  });

  it('never cuts the name, and says who shared it and that I saved it', () => {
    const els = card({ saved: true });
    expect(els.some((e) => e.props.numberOfLines !== undefined)).toBe(false);
    expect(says(els, 'Saved to Mine')).toBe(true);
    expect(els.find((e) => e.props.testID === 'c')?.props.accessibilityLabel).toBe('Burrito Bowl, 520 kcal · 42 g protein, shared by Alex P., saved to Mine');
  });

  it('puts whose it is above the picture and the name', () => {
    const els = card();
    const at = (find: (e: El) => boolean) => els.findIndex(find);
    expect(at((e) => e.type === 'RecipeTag')).toBeLessThan(at((e) => e.type === 'Svg'));
    expect(at((e) => e.type === 'RecipeTag')).toBeLessThan(at((e) => e.props.children === 'Burrito Bowl'));
  });

  it('has a star only when the recipe can be a favorite', () => {
    expect(has(card(), 'StarIcon')).toBe(false);
    const onToggle = vi.fn();
    const els = card({ tag: { kind: 'coach', label: 'Coach' }, star: { on: false, onToggle, testID: 'recipe-star-1' } });
    const star = els.find((e) => e.props.testID === 'recipe-star-1');
    expect(star?.props.accessibilityLabel).toBe('Add Burrito Bowl to favorites');
    (star?.props.onPress as () => void)();
    expect(onToggle).toHaveBeenCalledOnce();
    expect(has(els, 'StarIcon')).toBe(true);
  });
});
