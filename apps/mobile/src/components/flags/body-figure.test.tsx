import { describe, expect, it, vi } from 'vitest';
import type { ReactElement, ReactNode } from 'react';

// No renderer here (the app has none in its tests): the figure is called as a plain function and its element tree read.
vi.mock('react', async (importOriginal) => ({ ...(await importOriginal<typeof import('react')>()), useState: (v: unknown) => [v, () => {}], useEffect: () => {} }));
vi.mock('react-native', () => ({
  AccessibilityInfo: { isScreenReaderEnabled: () => Promise.resolve(false), addEventListener: () => ({ remove: () => {} }) },
  Pressable: 'Pressable',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', ClipPath: 'ClipPath', Defs: 'Defs', G: 'G', Path: 'Path', Circle: 'Circle', Text: 'SvgText' }));
vi.mock('@/theme/use-theme', () => ({
  useTheme: () => ({ colors: { mapSkin: '#skin', mapOutline: '#outline', mapRegion: '#region', bg: '#bg', warning: '#warn', selected: '#sel', onSelected: '#on', text2: '#t2' } }),
}));

import { FIGURE_BODY, FIGURE_MUSCLES, FIGURE_NEUTRAL, flagPins } from '@caltracker/shared';
import { BodyFigure } from './body-figure';

type El = ReactElement<{ d?: string; children?: ReactNode; onPress?: (e: unknown) => void }>;
const isEl = (n: unknown): n is El => typeof n === 'object' && n !== null && 'props' in n;

/** Every element in the tree, depth first (a Fragment-free tree: arrays and elements only). */
function walk(n: ReactNode, out: El[] = []): El[] {
  if (Array.isArray(n)) n.forEach((c) => walk(c as ReactNode, out));
  else if (isEl(n)) {
    out.push(n);
    walk(n.props.children, out);
  }
  return out;
}
const pathsOf = (n: ReactNode) => walk(n).filter((e) => e.type === 'Path').map((e) => e.props.d);

describe('BodyFigure (MoveKit art, react-native-svg)', () => {
  it.each(['front', 'back'] as const)('draws the %s figure from the shared paths: body, head, every region on both halves, neutral shapes and fine lines', (view) => {
    const d = pathsOf(BodyFigure({ view, width: 200, label: 'Front of body' }));
    const body = FIGURE_BODY[view];
    expect(d).toContain(body.body);
    expect(d).toContain(body.head);
    for (const ear of body.ears) expect(d).toContain(ear);
    for (const accent of body.accents) expect(d).toContain(accent);
    for (const shape of Object.values(FIGURE_MUSCLES[view])) expect(d.filter((x) => x === shape)).toHaveLength(2);
    for (const shape of FIGURE_NEUTRAL[view]) expect(d.filter((x) => x === shape)).toHaveLength(2);
  });

  it('a tap reports the body part under the finger, and a tap on a pin its own flag', () => {
    const onTap = vi.fn();
    const pins = flagPins([{ id: 'k', region: 'knee', side: 'L' }], 'front');
    const el: El = BodyFigure({ view: 'front', width: 200, label: 'Front', pins, onTap });
    expect(el.type).toBe('Pressable');
    // Scale is 1 at 200 wide: a tap on the pin is the left knee.
    el.props.onPress?.({ nativeEvent: { locationX: pins[0].x, locationY: pins[0].y } });
    expect(onTap).toHaveBeenLastCalledWith({ id: 'knee', side: 'L', kind: 'area' });
    // A tap on the viewer's right half of the front is the client's left.
    el.props.onPress?.({ nativeEvent: { locationX: 118, locationY: 150 } });
    expect(onTap.mock.calls.at(-1)?.[0]).toMatchObject({ side: 'L', kind: 'muscle' });
  });
});
