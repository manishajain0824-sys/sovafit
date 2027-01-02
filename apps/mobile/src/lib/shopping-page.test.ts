import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement, ReactNode } from 'react';

// The Shopping list page's wiring for added recipes, rendered with the fake hook runtime; the list itself is tested in
// use-shopping-list.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const share = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({ Alert: {}, ScrollView: 'ScrollView', Share: { share }, StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {} }, Text: 'Text', View: 'View', useWindowDimensions: () => ({ fontScale: 1 }) }));
const text = vi.hoisted(() => ({ large: false }));
vi.mock('@/lib/large-text', () => ({ isLargeText: () => text.large }));
vi.mock('@/components/food/food-type', () => ({ font: () => ({}), foodText: {} }));
vi.mock('@/components/food/icons', () => ({ ShareIcon: 'ShareIcon' }));
vi.mock('@/components/food/shopping-parts', () => ({ AddItemRow: 'AddItemRow', AddItemsSheet: 'AddItemsSheet', ItemSheet: 'ItemSheet', ListChip: 'ListChip', ListNameSheet: 'ListNameSheet', ShoppingRowView: 'ShoppingRowView' }));
vi.mock('@/components/ui', () => ({ Button: 'Button', ErrorText: 'ErrorText', Screen: 'Screen', Skeleton: 'Skeleton', Toast: 'Toast', useReduceMotion: () => false }));
vi.mock('@/components/ui/menu-sheet', () => ({ MenuSheet: 'MenuSheet' }));
vi.mock('@/components/ui/nav-buttons', () => ({ BackButton: 'BackButton' }));
vi.mock('@/theme/theme', () => ({ palette: {}, radius: {}, pressedOpacity: 0.5, TITLE_MAX_SCALE: 1.8 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ lift: () => ({}), scheme: 'light', colors: { bg: 'bg' } }) }));
const state = vi.hoisted((): { current: Record<string, unknown> } => ({ current: {} }));
vi.mock('@/lib/use-shopping-list', () => ({ useShoppingList: () => state.current }));

const { mount, unmount } = await import('./fake-hooks');
const Page = (await import('../app/(app)/meal-plan/shopping')).default;

type El = ReactElement<Record<string, unknown>>;
/** Every element in a tree of elements, not rendering the components inside. */
const all = (node: ReactNode): El[] => {
  if (Array.isArray(node)) return node.flatMap(all);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const el = node as El;
  return [el, ...all(el.props.children as ReactNode)];
};
const page = () => mount(Page).result() as El;
const ofType = (tree: El, type: string) => all(tree).filter((e) => e.type === type);

const row = (key: string) => ({ key, name: key, sub: '', amount: '1 g', checked: false, own: false, itemId: null, planKey: key });
const base = () => ({
  status: 'ready',
  offline: false,
  monday: '2027-01-04',
  hasPlan: true,
  lists: [],
  selected: 'plan',
  rows: { toBuy: [row('a'), row('b')], have: [], total: 2 },
  recipeNames: [],
  onList: [],
  error: null,
  select: vi.fn(),
  addItems: vi.fn(() => Promise.resolve(0)),
  reload: vi.fn(),
  toggle: vi.fn(),
  lastError: () => null,
});

beforeEach(() => {
  state.current = base();
});
afterEach(() => unmount());

describe('Shopping list page and added recipes', () => {
  const added = { ...row('r'), added: [{ recipeId: 'r1', name: 'Breakfast Sandwich', servings: 6 }] };
  it('a line with a recipe opens its sheet, ticked or not; a plan-only line does not', () => {
    state.current = { ...base(), rows: { toBuy: [added, row('a')], have: [{ ...added, key: 'h', checked: true }], total: 3 } };
    expect(ofType(page(), 'ShoppingRowView').map((r) => typeof r.props.onOpen)).toEqual(['function', 'undefined', 'function']);
  });
  it('at large text no line of the Plan list is cut: every row may take more lines', () => {
    state.current = { ...base(), rows: { toBuy: [added, row('a')], have: [], total: 2 } };
    text.large = true;
    try {
      expect(ofType(page(), 'ShoppingRowView').map((r) => [r.props.wrap, r.props.large])).toEqual([
        [true, true],
        [true, true],
      ]);
    } finally {
      text.large = false;
    }
  });
  it('the sheet takes the recipe off, and shows the failure text', async () => {
    const removeRecipe = vi.fn(() => Promise.resolve(true));
    state.current = { ...base(), removeRecipe };
    const sheet = () => ofType(page(), 'ItemSheet')[0].props.onRemoveRecipe as (id: string) => Promise<string | null>;
    expect(await sheet()('r1')).toBeNull();
    expect(removeRecipe).toHaveBeenCalledWith('r1');
    state.current = { ...base(), removeRecipe: () => Promise.resolve(false), lastError: () => 'No signal. Try again when you are back online.' };
    expect(await sheet()('r1')).toBe('No signal. Try again when you are back online.');
  });
});
