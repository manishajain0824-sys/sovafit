import { dragValue, moveThumb, type SliderScale, type Thumb } from './range-slider';

/** What a thumb's drag reads each time (kept in a ref by the slider, so a drag always sees the newest values). */
export type SliderLatest = { lo: number; hi: number; track: number; scale: SliderScale; onChange: (lo: number, hi: number) => void };

/**
 * The PanResponder config of one thumb. A thumb claims the touch both on the way down (capture) and on the way up, and
 * never gives it back until the finger lifts, so the sheet's scroll view or its swipe-to-dismiss cannot take the second
 * drag (MJ, real phone: a thumb moved once, then would not move again). `onDragging` tells the sheet to hold still
 * while a thumb is held, and is always cleared when the touch ends or is taken.
 */
export function thumbGesture(which: Thumb, latest: { current: SliderLatest }, start: { current: number }, onDragging: { current: ((dragging: boolean) => void) | undefined }) {
  const end = () => onDragging.current?.(false);
  return {
    onStartShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: () => {
      start.current = which === 'min' ? latest.current.lo : latest.current.hi;
      onDragging.current?.(true);
    },
    onPanResponderMove: (_e: unknown, g: { dx: number }) => {
      const c = latest.current;
      const [nlo, nhi] = moveThumb(which, dragValue(start.current, g.dx, c.track, c.scale), c.lo, c.hi, c.scale);
      if (nlo !== c.lo || nhi !== c.hi) c.onChange(nlo, nhi);
    },
    onPanResponderRelease: end,
    onPanResponderTerminate: end,
  };
}
