// The one loading shape the app uses: it fades slowly, and stands still with Reduce Motion.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const effects: (() => void | (() => void))[] = [];
const loop = vi.fn(() => ({ start: vi.fn(), stop: vi.fn() }));
let reduce = false;
vi.mock('react', () => ({ useEffect: (fn: () => void) => effects.push(fn), useRef: (v: unknown) => ({ current: v }) }));
vi.mock('react-native', () => ({
  Animated: { View: 'AnimatedView', Value: class { constructor(public v: number) {} }, loop, sequence: (a: unknown) => a, timing: () => ({}) },
}));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));
vi.mock('./button', () => ({ useReduceMotion: () => reduce }));
vi.mock('./kit-parts', () => ({ Chip: 'Chip' }));
vi.mock('./painter-style', () => ({ skeletonStyle: () => ({}) }));

const { Skeleton } = await import('./skeleton');
const run = (r: boolean) => {
  reduce = r;
  effects.length = 0;
  loop.mockClear();
  const el = Skeleton({}) as unknown as { props: { style: unknown[] } };
  effects.forEach((f) => f());
  return el;
};

describe('Skeleton', () => {
  beforeEach(() => undefined);
  it('fades when Reduce Motion is off', () => {
    run(false);
    expect(loop).toHaveBeenCalledOnce();
  });
  it('stands still with Reduce Motion: no animation, full opacity', () => {
    const el = run(true);
    expect(loop).not.toHaveBeenCalled();
    expect(el.props.style[1]).toEqual({ opacity: 1 });
  });
});
