import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { emptyNutrients, recipeMicroRows } from '../../../../../packages/shared/src/nutrition/food-nutrients';

// Called as a function (no renderer): React Native's primitives are plain tags here, useState is held by the test.
let open = false;
let fontScale = 1;
vi.mock('react', () => ({ useState: () => [open, (v: boolean) => { open = v; }] }));
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s }, Pressable: 'Pressable', Text: 'Text', View: 'View', useWindowDimensions: () => ({ fontScale }) }));
vi.mock('@caltracker/design-tokens', () => ({ tapTarget: { min: 44 } }));
vi.mock('@caltracker/shared', () => import('../../../../../packages/shared/src/nutrition/food-nutrients'));
vi.mock('@/components/ui/icons', () => ({ ChevronIcon: 'ChevronIcon' }));
vi.mock('@/lib/large-text', () => ({ isLargeText: (s: number) => s >= 1.5, numberFit: (large: boolean) => (large ? { numberOfLines: 1 } : {}) }));
vi.mock('@/theme/theme', () => ({ palette: { line: 'l', text: 't', text2: 't2', accentText: 'a' }, pressedOpacity: 0.75 }));
vi.mock('./food-type', () => ({ font: (w: number, size: number) => ({ w, size }) }));

const { RecipeMicros } = await import('./recipe-micros');

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown; testID?: string } };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};
const rows = recipeMicroRows({ ...emptyNutrients(), fiber: 7.9, sodium: 612 }, ['sugar']);
const els = () => walk(RecipeMicros({ rows }));
const find = (id: string) => els().find((e) => e.props.testID === id);

describe('RecipeMicros', () => {
  it('is closed at first, behind a 44 pt button that opens it', () => {
    open = false;
    expect(find('recipe-micros')).toBeUndefined();
    const toggle = find('recipe-micros-toggle')!;
    expect(toggle.props.accessibilityState).toEqual({ expanded: false });
    expect(els().find((e) => e.type === 'ChevronIcon')!.props.direction).toBe('down');
    (toggle.props.onPress as () => void)();
    expect(find('recipe-micros')).toBeDefined();
    expect(els().find((e) => e.type === 'ChevronIcon')!.props.direction).toBe('up');
  });

  it('lists every number, with a dash for one nobody has', () => {
    open = true;
    expect(find('recipe-micro-fiber')!.props.accessibilityLabel).toBe('Fiber 7.9 g');
    expect(find('recipe-micro-sodium')!.props.accessibilityLabel).toBe('Sodium 612 mg');
    expect(find('recipe-micro-sugar')!.props.accessibilityLabel).toBe('Sugar no number');
    expect(find('recipe-micro-iron')!.props.accessibilityLabel).toBe('Iron no number');
    expect(els().filter((e) => e.props.testID?.startsWith('recipe-micro-') && e.props.testID !== 'recipe-micros-toggle')).toHaveLength(11);
  });

  it('keeps the word "Micronutrients" on one line at the largest text', () => {
    const word = () => els().find((e) => e.props.children === 'Micronutrients')!.props.numberOfLines;
    fontScale = 2;
    expect(word()).toBe(1);
    fontScale = 1;
    expect(word()).toBeUndefined();
  });

  it('is two columns, and one at the largest text', () => {
    open = true;
    const wide = () => Object.assign({}, ...([find('recipe-micro-iron')!.props.style].flat().filter(Boolean) as object[])) as { width: string };
    fontScale = 1;
    expect(wide().width).toBe('47%');
    fontScale = 2;
    expect(wide().width).toBe('100%');
    fontScale = 1;
  });
});

describe('the same list on every recipe page', () => {
  const page = (f: string) => readFileSync(join(__dirname, '../../app/(app)/recipes', f), 'utf8');

  it('is on my own and my coach\'s recipes, and on a shared one', () => {
    expect(page('[id].tsx')).toContain('micros={recipe.microRows}');
    expect(page('shared/[id].tsx')).toContain('micros={recipeMicroRows(share.perServing, share.perServing.unknown ?? [])}');
  });
});
