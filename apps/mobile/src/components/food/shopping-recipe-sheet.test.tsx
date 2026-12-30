import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement, ReactNode } from 'react';
import type { ShoppingRow } from '@/lib/shopping-logic';

// The line sheet of a line with added recipes, and how such a row opens it. Rendered with the fake hook runtime.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('../../lib/fake-hooks')).hooks }));
vi.mock('react-native', () => ({ Keyboard: {}, Platform: {}, Pressable: 'Pressable', StyleSheet: { create: (s: unknown) => s }, Text: 'Text', TextInput: 'TextInput', View: 'View' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Rect: 'Rect' }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 } }));
vi.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: 'BottomSheet' }));
vi.mock('@/components/ui', () => ({ Button: 'Button', ErrorText: 'ErrorText', TextField: 'TextField' }));
vi.mock('@/theme/theme', () => ({ palette: {}, contentMaxWidth: 600, inputFill: 'i', pressedOpacity: 0.5 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({}) }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: {} }));
vi.mock('./icons', () => ({ AddMark: 'AddMark', CloseIcon: 'CloseIcon', SearchIcon: 'SearchIcon', TickMark: 'TickMark' }));

const { mount, unmount } = await import('../../lib/fake-hooks');
const { ItemSheet, ShoppingRowView } = await import('./shopping-parts');

type El = ReactElement<Record<string, unknown>>;
const all = (node: ReactNode): El[] => {
  if (Array.isArray(node)) return node.flatMap(all);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const el = node as El;
  return [el, ...all(el.props.children as ReactNode)];
};
const words = (el: El): string => all(el).flatMap((e) => (typeof e.props.children === 'string' ? [e.props.children] : [])).join(' ');

const row: ShoppingRow = {
  key: 'plan:g:spinach',
  name: 'Spinach',
  sub: 'Breakfast Sandwich, Green Bowl · 3 servings',
  amount: '150 g',
  checked: false,
  own: false,
  itemId: null,
  planKey: 'g:spinach',
  added: [
    { recipeId: 'r1', name: 'Breakfast Sandwich', servings: 2 },
    { recipeId: 'r2', name: 'Green Bowl', servings: 1 },
  ],
};
const props = () => ({ row, onClose: vi.fn(), onSave: vi.fn(), onRemove: vi.fn(), onRemoveRecipe: vi.fn<(id: string) => Promise<string | null>>(() => Promise.resolve(null)) });

/** The sheet's frame, and its form rendered. */
const open = (p: ReturnType<typeof props>) => {
  const frame = ItemSheet(p) as unknown as El;
  const form = frame.props.children as El;
  const view = mount(() => (form.type as (x: unknown) => unknown)(form.props));
  return { frame, tree: () => view.result() as El };
};
const buttons = (tree: El) => all(tree).filter((e) => e.props.testID === 'shopping-recipe-remove');

afterEach(() => unmount());

describe('a line with added recipes', () => {
  it('opens a sheet with the line and a remove for each recipe, and no amount field', () => {
    const { frame, tree } = open(props());
    expect([frame.props.title, frame.props.sub]).toEqual(['Spinach', row.sub]);
    expect(buttons(tree()).map(words)).toEqual(['Remove Breakfast Sandwich from the list', 'Remove Green Bowl from the list']);
    expect(all(tree()).some((e) => e.type === 'TextField' || e.type === 'Button')).toBe(false);
  });
  it('removes that recipe and closes', async () => {
    const p = props();
    const { tree } = open(p);
    await (buttons(tree())[1]!.props.onPress as () => unknown)();
    expect(p.onRemoveRecipe).toHaveBeenCalledWith('r2');
    expect(p.onClose).toHaveBeenCalled();
  });
  it('stays open and says why when it fails', async () => {
    const p = props();
    p.onRemoveRecipe.mockResolvedValue('No signal. Try again when you are back online.');
    const { tree } = open(p);
    await (buttons(tree())[0]!.props.onPress as () => unknown)();
    expect(p.onClose).not.toHaveBeenCalled();
    expect(all(tree()).find((e) => e.props.testID === 'shopping-item-error')?.props.children).toBe('No signal. Try again when you are back online.');
  });
  it('the row opens from its text, read with where it comes from', () => {
    const tree = ShoppingRowView({ row, first: true, onToggle: vi.fn(), onOpen: vi.fn() }) as unknown as El;
    const body = all(tree).find((e) => e.props.testID === 'shopping-row-spinach-open')!;
    expect(body.props.accessibilityLabel).toBe(`Spinach, 150 g. ${row.sub}`);
    expect(body.props.accessibilityHint).toBeUndefined();
  });
});
