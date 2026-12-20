import { dragValue, moveThumb, type SliderScale, type Thumb } from './range-slider';

/** What a thumb's drag reads each time (kept in a ref by the slider, so a drag always sees the newest values). */
export type SliderLatest = { lo: number; hi: number; track: number; scale: SliderScale; onChange: (lo: number, hi: number) => void };

/**
 * The PanResponder config of one thumb. Found on the simulator (main build, 19 Dec): drags themselves work again and again, but
 * once the two thumbs meet only the top one can be grabbed, so dragging it back apart looks stuck. While they sit on the same
 * spot the finger's side picks the thumb (left = min, right = max, decided afresh on every move). The thumb also claims the touch and holds the
 * sheet's scroll while a finger is on it (`onDragging`, always cleared when the touch ends or is taken).
 */
export function thumbGesture(which: Thumb, latest: { current: SliderLatest }, start: { current: number }, onDragging: { current: ((dragging: boolean) => void) | undefined }) {
  // While the two thumbs sit on the same spot only one is reachable (the top one), so that touch carries whichever thumb the
  // finger's current side calls for (left of the start = min, right = max), with no lock: a wobble either way never gets it stuck.
  const stacked: { current: boolean } = { current: false };
  const end = () => {
    stacked.current = false;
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
      stacked.current = c.lo === c.hi;
      start.current = which === 'min' ? c.lo : c.hi;
      onDragging.current?.(true);
    },
    onPanResponderMove: (_e: unknown, g: { dx: number }) => {
      const c = latest.current;
      if (stacked.current) {
        const v = dragValue(start.current, g.dx, c.track, c.scale);
        const lo = Math.min(v, start.current);
        const hi = Math.max(v, start.current);
        if (lo !== c.lo || hi !== c.hi) c.onChange(lo, hi);
        return;
      }
      const [nlo, nhi] = moveThumb(which, dragValue(start.current, g.dx, c.track, c.scale), c.lo, c.hi, c.scale);
      if (nlo !== c.lo || nhi !== c.hi) c.onChange(nlo, nhi);
    },
    onPanResponderRelease: end,
    onPanResponderTerminate: end,
  };
}
