import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock('@/lib/log-meal-logic', () => import('../../lib/log-meal-logic'));
vi.mock('@/components/ui/app-modal', () => ({ Modal: 'Modal' }));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75, radius: { tile: 14 }, contentMaxWidth: 600, sheetFill: 'x' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { heading: {} } }));

const { CreateMenu } = await import('./create-menu');

type El = { type: unknown; props: { testID?: string; accessibilityLabel?: string; accessibilityViewIsModal?: boolean; onPress?: () => void; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};

describe('CreateMenu', () => {
  const tree = (props: Partial<Parameters<typeof CreateMenu>[0]> = {}) => walk(CreateMenu({ visible: true, onPick: () => undefined, onClose: () => undefined, ...props }));

  it('offers Custom food, New meal and Type calories', () => {
    expect(tree().filter((e) => String(e.props.testID ?? '').startsWith('create-') && !['create-backdrop', 'create-close', 'create-menu'].includes(e.props.testID ?? '')).map((e) => e.props.accessibilityLabel)).toEqual(['Custom food', 'New meal', 'Type calories']);
  });

  it('reports the tapped entry', () => {
    const onPick = vi.fn();
    tree({ onPick }).find((e) => e.props.testID === 'create-type_calories')?.props.onPress?.();
    expect(onPick).toHaveBeenCalledWith('type_calories');
  });

  it('puts the scrim beside the sheet, not around it, and fades in (no slide with an inner scrim)', () => {
    const els = tree();
    const modal = els.find((e) => e.type === 'Modal');
    expect((modal?.props as { animationType?: string }).animationType).toBe('fade');
    const backdrop = els.find((e) => e.props.testID === 'create-backdrop');
    expect(backdrop?.props.children).toBeUndefined();
    expect(backdrop?.props.onPress).toBeTypeOf('function');
    expect(els.find((e) => e.props.accessibilityViewIsModal)).toBeDefined();
  });
});
