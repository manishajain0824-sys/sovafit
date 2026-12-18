import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('@/theme/theme', () => ({ palette: {}, mealIconTile: 'tile', pressedOpacity: 0.75, radius: { tile: 14 } }));
vi.mock('./meal-type-icon', () => ({ MealTypeIcon: 'MealTypeIcon' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ lift: () => null }) }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { heading: {} } }));

const { AddToCard } = await import('./add-to-card');

type El = { type: unknown; props: { testID?: string; accessibilityRole?: string; accessibilityLabel?: string; accessibilityState?: { selected?: boolean }; disabled?: boolean; onPress?: () => void; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};

describe('AddToCard', () => {
  const tree = (props: Partial<Parameters<typeof AddToCard>[0]> = {}) =>
    walk(AddToCard({ visible: true, suggested: 'Lunch', onPick: () => undefined, onClose: () => undefined, ...props }));

  it('offers the four meals, each with an icon', () => {
    const rows = tree().filter((e) => String(e.props.testID ?? '').startsWith('add-to-') && e.props.testID !== 'add-to-backdrop' && e.props.testID !== 'add-to-close');
    expect(rows.map((r) => r.props.accessibilityLabel)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snack']);
    // Owner, 17 Dec 2026: an icon tile per row (not an emoji), one per meal type.
    expect(tree().filter((e) => e.type === 'MealTypeIcon').map((e) => (e.props as { type?: string }).type)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snack']);
  });

  it('marks the time-of-day meal as selected', () => {
    const sel = tree({ suggested: 'Dinner' }).filter((e) => e.props.accessibilityState?.selected === true);
    expect(sel.map((e) => e.props.accessibilityLabel)).toEqual(['Dinner']);
  });

  it('adds with the tapped meal', () => {
    const onPick = vi.fn();
    tree({ onPick }).find((e) => e.props.testID === 'add-to-Snack')?.props.onPress?.();
    expect(onPick).toHaveBeenCalledWith('Snack');
  });

  it('ignores taps while an add is running', () => {
    const rows = tree({ disabled: true }).filter((e) => e.props.testID === 'add-to-Lunch');
    expect(rows[0]?.props.disabled).toBe(true);
  });

  it('keeps the meal rows out of the backdrop button (VoiceOver would hide them)', () => {
    const backdrop = tree().find((e) => e.props.testID === 'add-to-backdrop');
    expect(backdrop?.props.children).toBeUndefined();
    expect(backdrop?.props.onPress).toBeTypeOf('function');
  });

  it('can be dismissed inside the modal card (VoiceOver escape and a Close button)', () => {
    const onClose = vi.fn();
    const els = tree({ onClose });
    const card = els.find((e) => (e.props as { accessibilityViewIsModal?: boolean }).accessibilityViewIsModal);
    (card?.props as { onAccessibilityEscape?: () => void }).onAccessibilityEscape?.();
    els.find((e) => e.props.testID === 'add-to-close')?.props.onPress?.();
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
