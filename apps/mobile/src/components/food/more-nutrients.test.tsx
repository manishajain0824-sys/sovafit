import { describe, expect, it, vi } from 'vitest';
import { nutrientsOf, sumNutrients } from '@caltracker/shared';

// Called as a function (no renderer): React Native's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/theme/theme', () => ({ palette: {}, pressedOpacity: 0.75 }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { muted: {} } }));
vi.mock('./tab-icons', () => ({ ThinChevron: 'ThinChevron' }));
vi.mock('@/components/ui/skeleton', () => ({ Skeleton: 'Skeleton' }));

const { MoreNutrientsShape, NutrientRows } = await import('./more-nutrients');

type El = { type: unknown; props: { testID?: string; accessibilityLabel?: string; accessibilityState?: unknown; onPress?: () => void; children?: unknown } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const texts = (els: El[]) => els.filter((e) => e.type === 'Text').map((e) => e.props.children);
const full = nutrientsOf({ sugar: 24.3, addedSugar: 9.5, fiber: 14.2, satFat: 5.1, sodium: 1980 });
const tree = (over: Partial<Parameters<typeof NutrientRows>[0]> = {}) => walk(NutrientRows({ sum: full, of: 'meals', testID: 'n', open: false, onToggle: () => undefined, ...over }));

describe('More nutrients', () => {
  it('folded: only the line itself', () => {
    const els = tree();
    expect(texts(els)).toEqual(['More nutrients']);
    expect(els.find((e) => e.props.testID === 'n-toggle')?.props.accessibilityState).toEqual({ expanded: false });
  });
  it('open: the five numbers in the drawn order, and no last line when all are known', () => {
    expect(texts(tree({ open: true }))).toEqual(['More nutrients', 'Total sugars', '24.3 g', 'Added sugars', '9.5 g', 'Fiber', '14.2 g', 'Saturated fat', '5.1 g', 'Sodium', '1,980 mg']);
  });
  it('an unknown number is a dash (read as "not known"), a known 0 is 0 g; one food with a gap is not a partial sum', () => {
    const els = tree({ open: true, of: 'foods', sum: nutrientsOf({ sugar: 4.8, fiber: 0.2, satFat: 0, sodium: 1 }) });
    expect(texts(els)).toEqual(['More nutrients', 'Total sugars', '4.8 g', 'Added sugars', '—', 'Fiber', '0.2 g', 'Saturated fat', '0 g', 'Sodium', '1 mg']);
    expect(els.find((e) => e.props.testID === 'n-addedSugar')?.props.accessibilityLabel).toBe('Added sugars, not known');
  });
  it('says the total can be higher only when open and a sum misses a part', () => {
    const sum = sumNutrients([full, nutrientsOf({ sugar: 1 })]);
    expect(texts(tree({ open: true, sum })).at(-1)).toBe('Some meals don’t have every number, so the real total can be higher.');
    expect(texts(tree({ open: true, of: 'foods', sum })).at(-1)).toMatch(/^Some foods /);
    expect(texts(tree({ sum }))).toEqual(['More nutrients']);
  });
  it('no line at all when nothing is known', () => {
    expect(NutrientRows({ sum: nutrientsOf(null), of: 'meals', testID: 'n', open: true, onToggle: () => undefined })).toBeNull();
  });
  it('a tap toggles', () => {
    const onToggle = vi.fn();
    tree({ onToggle }).find((e) => e.props.testID === 'n-toggle')?.props.onPress?.();
    expect(onToggle).toHaveBeenCalledOnce();
  });
});

describe('More nutrients, while the day is read', () => {
  it('one grey shape in a line as tall as the real one, in the colour it is given, and nothing to tap', () => {
    const els = walk(MoreNutrientsShape({ testID: 's', color: 'c' }));
    expect(els[0]?.props.testID).toBe('s');
    const shapes = els.filter((e) => e.type === 'Skeleton');
    expect(shapes.map((e) => (e.props as { color?: string }).color)).toEqual(['c']);
    expect(els.some((e) => e.type === 'Pressable')).toBe(false);
    const real = tree().find((e) => e.props.testID === 'n-toggle')?.props as unknown as { style: (s: { pressed: boolean }) => unknown[] };
    const line = els.find((e) => (e.props.children as El | undefined)?.type === 'Skeleton')?.props as unknown as { style: unknown };
    expect(line.style).toBe(real.style({ pressed: false })[0]);
  });
});
