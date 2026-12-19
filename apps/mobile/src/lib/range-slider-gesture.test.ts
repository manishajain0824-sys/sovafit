import { describe, expect, it, vi } from 'vitest';
import { thumbGesture, type SliderLatest } from './range-slider-gesture';

const scale = { min: 0, max: 1000, step: 10 };
const setup = (lo = 0, hi = 1000) => {
  const onChange = vi.fn();
  const latest = { current: { lo, hi, track: 200, scale, onChange } as SliderLatest };
  const start = { current: 0 };
  const onDragging = vi.fn();
  const gesture = (which: 'min' | 'max') => thumbGesture(which, latest, start, { current: onDragging });
  return { latest, start, onDragging, onChange, gesture };
};

describe('thumb gesture', () => {
  it('claims the touch on the way down and the way up and never gives it back', () => {
    const g = setup().gesture('max');
    expect(g.onStartShouldSetPanResponder()).toBe(true);
    expect(g.onStartShouldSetPanResponderCapture()).toBe(true);
    expect(g.onMoveShouldSetPanResponderCapture()).toBe(true);
    expect(g.onPanResponderTerminationRequest()).toBe(false);
    expect(g.onShouldBlockNativeResponder()).toBe(true);
  });
  it('holds the sheet while a thumb is down and lets go when the finger lifts or the touch is taken', () => {
    const { gesture, onDragging } = setup();
    const g = gesture('max');
    g.onPanResponderGrant();
    expect(onDragging).toHaveBeenLastCalledWith(true);
    g.onPanResponderRelease();
    expect(onDragging).toHaveBeenLastCalledWith(false);
    g.onPanResponderGrant();
    g.onPanResponderTerminate();
    expect(onDragging).toHaveBeenLastCalledWith(false);
  });
  it('drags the same thumb again after letting go (from where it now is), then the other one', () => {
    const { gesture, latest, onChange } = setup();
    const max = gesture('max');
    max.onPanResponderGrant();
    max.onPanResponderMove({}, { dx: -100 });
    const [lo1, hi1] = onChange.mock.calls.at(-1) as [number, number];
    expect(hi1).toBeLessThan(1000);
    max.onPanResponderRelease();
    // The slider re-renders with the new values; the next drag starts from them.
    latest.current = { ...latest.current, lo: lo1, hi: hi1 };
    max.onPanResponderGrant();
    max.onPanResponderMove({}, { dx: -50 });
    const [, hi2] = onChange.mock.calls.at(-1) as [number, number];
    expect(hi2).toBeLessThan(hi1);
    max.onPanResponderRelease();
    latest.current = { ...latest.current, hi: hi2 };
    const min = gesture('min');
    min.onPanResponderGrant();
    min.onPanResponderMove({}, { dx: 40 });
    const [lo3] = onChange.mock.calls.at(-1) as [number, number];
    expect(lo3).toBeGreaterThan(0);
  });

  it('lets either direction pull the thumbs apart when they sit on the same spot, even after a wobble', () => {
    for (const grabbed of ['min', 'max'] as const) {
      const left = setup(500, 500);
      const gl = left.gesture(grabbed);
      gl.onPanResponderGrant();
      gl.onPanResponderMove({}, { dx: -60 });
      const [lo, hi] = left.onChange.mock.calls.at(-1) as [number, number];
      expect(lo).toBeLessThan(500);
      expect(hi).toBe(500);

      const right = setup(500, 500);
      const gr = right.gesture(grabbed);
      gr.onPanResponderGrant();
      gr.onPanResponderMove({}, { dx: -2 });
      gr.onPanResponderMove({}, { dx: 60 });
      const [lo2, hi2] = right.onChange.mock.calls.at(-1) as [number, number];
      expect(lo2).toBe(500);
      expect(hi2).toBeGreaterThan(500);
    }
  });
  it('works with both thumbs at the scale minimum: a wobble left then a drag right opens the range', () => {
    const { gesture, onChange } = setup(0, 0);
    const g = gesture('max');
    g.onPanResponderGrant();
    g.onPanResponderMove({}, { dx: -5 });
    g.onPanResponderMove({}, { dx: 80 });
    const [lo, hi] = onChange.mock.calls.at(-1) as [number, number];
    expect(lo).toBe(0);
    expect(hi).toBeGreaterThan(0);
  });
});
