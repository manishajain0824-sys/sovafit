import { describe, expect, it, vi } from 'vitest';

// Called as a function (no renderer): React Native's and SVG's primitives are plain tags here.
vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, absoluteFill: {} }, Text: 'Text', View: 'View' }));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle' }));
vi.mock('@/components/food/plan-parts', () => ({ CheckIcon: 'CheckIcon', ReplacedIcon: 'ReplacedIcon', ShuffleIcon: 'ShuffleIcon' }));
vi.mock('@/components/food/food-type', () => ({ font: () => ({}), foodText: { muted: {} } }));
vi.mock('@/theme/theme', () => ({ palette: { text2: 'T2', successBg: 'S', fill: 'F', line: 'L' } }));

const { Mark, NotLoggedIcon } = await import('./your-week-parts');

type El = { type: unknown; props: Record<string, unknown> };
const walk = (n: unknown, out: El[] = []): El[] => {
  if (Array.isArray(n)) n.forEach((c) => walk(c, out));
  else if (n && typeof n === 'object' && 'props' in n) {
    out.push(n as El);
    walk((n as El).props.children, out);
  }
  return out;
};

describe('Not logged mark', () => {
  it('is a dashed circle, 3.2 on / 3.2 off with round caps, as the mockup draws it', () => {
    const circle = walk(NotLoggedIcon()).find((e) => e.type === 'Circle');
    expect(circle?.props).toMatchObject({ r: 7, strokeDasharray: '3.2 3.2', strokeLinecap: 'round', strokeWidth: 2.6, fill: 'none' });
  });
});

describe('Mark', () => {
  const label = (state: Parameters<typeof Mark>[0]['state']) => (Mark({ state }) as unknown as El).props.accessibilityLabel;
  it('reads each state aloud', () => {
    expect(label('not_logged')).toBe('Not logged');
    expect(label('upcoming')).toBe('Coming up');
    expect(label('free')).toBe('Free day');
    expect(label('as_planned')).toBe('As planned');
    expect(label('swapped')).toBe('Swapped in plan');
    expect(label('other')).toBe('Something else');
  });
  it('draws the dashed circle only for not logged', () => {
    expect(walk(Mark({ state: 'not_logged' })).some((e) => e.type === NotLoggedIcon)).toBe(true);
    expect(walk(Mark({ state: 'free' })).some((e) => e.type === NotLoggedIcon)).toBe(false);
  });
});
