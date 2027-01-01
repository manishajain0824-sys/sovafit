import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
let window_ = { fontScale: 1, width: 390 };
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', useWindowDimensions: () => window_ }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 } }));
vi.mock('@/lib/large-text', () => ({ isLargeText: (s: number) => s >= 1.5 }));
vi.mock('@/theme/theme', () => ({ palette: { primary: 'p', onPrimary: 'on' }, pressedOpacity: 0.75 }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ lift: () => ({}) }) }));
vi.mock('./food-type', () => ({ font: (w: number, size: number) => ({ w, size }) }));
vi.mock('./icons', () => ({ PlusIcon: 'PlusIcon' }));

const { NewRecipePill } = await import('./new-recipe-pill');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };
const el = (onPress = () => {}) => NewRecipePill({ onPress }) as unknown as El;
const label = () => (el().props.children as El[])[1].props.children;

describe('NewRecipePill', () => {
  it('is a 44 pt "New recipe" button that opens the form', () => {
    const onPress = vi.fn();
    const b = el(onPress);
    expect([b.props.accessibilityRole, b.props.accessibilityLabel, b.props.testID]).toEqual(['button', 'New recipe', 'recipes-new-top']);
    const style = (b.props.style as (s: { pressed: boolean }) => object[])({ pressed: false }).filter(Boolean);
    expect(Object.assign({}, ...style)).toMatchObject({ minHeight: 44, backgroundColor: 'p' });
    (b.props.onPress as () => void)();
    expect(onPress).toHaveBeenCalled();
  });

  it('says "New" on a narrow phone and at the largest text, so nothing overlaps', () => {
    expect(label()).toBe('New recipe');
    window_ = { fontScale: 1, width: 375 };
    expect(label()).toBe('New');
    window_ = { fontScale: 2, width: 430 };
    expect(label()).toBe('New');
    window_ = { fontScale: 1, width: 390 };
  });
});
