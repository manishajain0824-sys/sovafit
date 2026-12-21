import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
const push = vi.fn();
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s }, Pressable: 'Pressable' }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push }) }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 } }));
vi.mock('@/theme/theme', () => ({ palette: { surface: 's' }, elevatedFill: 'w', pressedOpacity: 0.75 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ restyled: true, lift: () => ({}) }) }));
vi.mock('@/theme/dynamic-color', () => ({ dynamicColor: () => 'e' }));
vi.mock('./icons', () => ({ ListTicksIcon: 'ListTicksIcon' }));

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

  it('opens the shopping list', () => {
    el().props.onPress!();
    expect(push).toHaveBeenCalledWith(SHOPPING_LIST_ROUTE);
    expect(SHOPPING_LIST_ROUTE).toBe('/meal-plan/shopping');
  });
});
