import { dragValue, moveThumb, type SliderScale, type Thumb } from './range-slider';

/** What a thumb's drag reads each time (kept in a ref by the slider, so a drag always sees the newest values). */
export type SliderLatest = { lo: number; hi: number; track: number; scale: SliderScale; onChange: (lo: number, hi: number) => void };

/**
 * The PanResponder config of one thumb. Found on the simulator (main build, 19 Dec): drags themselves work again and again, but
 * once the two thumbs meet only the top one can be grabbed, so dragging it back apart looks stuck. While they sit on the same
 * spot the first sideways move now picks the thumb (left = min, right = max). The thumb also claims the touch and holds the
 * sheet's scroll while a finger is on it (`onDragging`, always cleared when the touch ends or is taken).
 */
export function thumbGesture(which: Thumb, latest: { current: SliderLatest }, start: { current: number }, onDragging: { current: ((dragging: boolean) => void) | undefined }) {
  // While the two thumbs sit on the same spot only one is reachable (the top one), so the first sideways move chooses which
  // thumb the finger carries: left takes the min thumb, right takes the max thumb. Otherwise the finger carries its own.
  const chosen: { current: Thumb | null } = { current: null };
  const end = () => {
    chosen.current = null;
    onDragging.current?.(false);
  };
  return {
    onStartShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: () => {
      const c = latest.current;
      chosen.current = c.lo === c.hi ? null : which;
      start.current = which === 'min' ? c.lo : c.hi;
      onDragging.current?.(true);
    },
    onPanResponderMove: (_e: unknown, g: { dx: number }) => {
      const c = latest.current;
      if (chosen.current === null) {
        if (Math.abs(g.dx) < 2) return;
        chosen.current = g.dx < 0 ? 'min' : 'max';
        start.current = c.lo; // lo === hi here
      }
      const [nlo, nhi] = moveThumb(chosen.current, dragValue(start.current, g.dx, c.track, c.scale), c.lo, c.hi, c.scale);
      if (nlo !== c.lo || nhi !== c.hi) c.onChange(nlo, nhi);
    },
    onPanResponderRelease: end,
    onPanResponderTerminate: end,
  };
}
