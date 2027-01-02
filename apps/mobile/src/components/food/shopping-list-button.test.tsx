import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
const push = vi.fn();
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push }) }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 }, accentLarge: { light: { border: 'accentEdge' } } }));
vi.mock('@/theme/theme', () => ({ palette: { surface: 's', primary: 'p', onPrimary: 'on', accentText: 'accent' }, elevatedFill: 'w', pressedOpacity: 0.75, mealCardShadow: 'x', mealTileEdge: 'e' }));
vi.mock('./food-type', () => ({ font: (w: number, size: number) => ({ w, size }) }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light', restyled: true, lift: () => ({}) }) }));
vi.mock('./icons', () => ({ CartIcon: 'CartIcon' }));

const { ShoppingListButton, SHOPPING_LIST_ROUTE } = await import('./shopping-list-button');

type Props = { accessibilityLabel?: string; accessibilityRole?: string; testID?: string; onPress?: () => void; style?: (s: { pressed: boolean }) => unknown[] };

describe('ShoppingListButton (My meal plan, top right: MJ 20 Dec, Q2)', () => {
  const el = (p: Parameters<typeof ShoppingListButton>[0] = {}) => ShoppingListButton(p) as unknown as { type: unknown; props: Props };

  it('is a round 44 pt button named "Shopping list"', () => {
    const b = el();
    expect(b.type).toBe('Pressable');
    expect(b.props.accessibilityRole).toBe('button');
    expect(b.props.accessibilityLabel).toBe('Shopping list');
    expect(b.props.testID).toBe('meal-plan-shopping');
    const round = Object.assign({}, ...(b.props.style!({ pressed: false }).filter(Boolean) as object[])) as { width: number; height: number; borderRadius: number };
    expect([round.width, round.height, round.borderRadius]).toEqual([44, 44, 22]);
  });

  it('shows a cart, drawn big enough to read (Luis, 1 Jan 2027)', () => {
    const icon = (el().props as { children?: unknown }).children as [{ type: unknown; props: { size: number } }, unknown];
    expect([icon[0].type, icon[0].props.size]).toEqual(['CartIcon', 25]);
  });

  it('opens the shopping list', () => {
    el().props.onPress!();
    expect(push).toHaveBeenCalledWith(SHOPPING_LIST_ROUTE);
    expect(SHOPPING_LIST_ROUTE).toBe('/meal-plan/shopping');
  });
});

// The recipe page's header (Luis, 29 Dec 2026, drawing-v10): accent outline and the count of items still to buy.
describe('ShoppingListButton on the recipe page', () => {
  type El = { type: unknown; props: Record<string, unknown> & { children?: unknown; style?: unknown; testID?: string } };
  const walk = (n: unknown, out: El[] = []): El[] => {
    if (Array.isArray(n)) n.forEach((c) => walk(c, out));
    else if (n && typeof n === 'object' && 'props' in n) {
      out.push(n as El);
      walk((n as El).props.children, out);
    }
    return out;
  };
  const flat = (s: unknown) => Object.assign({}, ...([s].flat(3).filter(Boolean) as object[])) as Record<string, unknown>;
  const els = (p: Parameters<typeof ShoppingListButton>[0]) => walk(ShoppingListButton(p));
  const root = (p: Parameters<typeof ShoppingListButton>[0]) => els(p)[0];
  const style = (e: El) => flat((e.props.style as (s: { pressed: boolean }) => unknown)({ pressed: false }));

  it('accent: accent outline and icon', () => {
    expect(style(root({ accent: true }))).toMatchObject({ borderWidth: 1.5, borderColor: 'accentEdge', width: 44, height: 44 });
    expect(els({ accent: true }).find((e) => e.type === 'CartIcon')!.props.color).toBe('accent');
    expect(style(root({})).borderColor).toBe('e');
  });

  it('shows the count in a badge that can grow with its text, which is capped', () => {
    const all = els({ accent: true, count: 8, testID: 'x' });
    const badge = all.find((e) => e.props.testID === 'x-badge')!;
    const word = walk(badge.props.children)[0];
    expect(word.props.children).toBe(8);
    expect(word.props.maxFontSizeMultiplier).toBe(1.4);
    const box = flat(badge.props.style);
    expect(box).toMatchObject({ position: 'absolute', minWidth: 19, minHeight: 19 });
    expect([box.width, box.height]).toEqual([undefined, undefined]);
    // The count is read with the button; no extra words.
    expect(root({ count: 8 }).props.accessibilityValue).toEqual({ text: '8' });
  });

  it('no badge when nothing is left to buy or the list is not read yet', () => {
    for (const count of [0, null, undefined]) {
      expect(els({ count, testID: 'x' }).some((e) => e.props.testID === 'x-badge')).toBe(false);
      expect(root({ count }).props.accessibilityValue).toBeUndefined();
    }
  });
});
