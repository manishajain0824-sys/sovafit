// Value and step mapping of the two-thumb range slider in the Filter sheet (Per serving). Pure, so it is unit tested;
// the component (components/food/range-slider.tsx) only turns touches into these calls. A thumb at its end of the
// scale means "no limit" on that side (setFilterRange in @caltracker/shared turns that into null).
export type SliderScale = { min: number; max: number; step: number };
export type Thumb = 'min' | 'max';

/** Clamps to the scale and snaps to the nearest step. */
export function snapValue(v: number, s: SliderScale): number {
  const clamped = Math.min(Math.max(v, s.min), s.max);
  const snapped = s.min + Math.round((clamped - s.min) / s.step) * s.step;
  return Math.min(snapped, s.max);
}

/** 0 at the scale's min, 1 at its max. */
export function valueToFraction(v: number, s: SliderScale): number {
  return s.max === s.min ? 0 : (Math.min(Math.max(v, s.min), s.max) - s.min) / (s.max - s.min);
}

/** The snapped value a thumb reaches when dragged `dx` px from `startValue` along a track `trackWidth` px long. */
export function dragValue(startValue: number, dx: number, trackWidth: number, s: SliderScale): number {
  if (trackWidth <= 0) return snapValue(startValue, s);
  return snapValue(startValue + (dx / trackWidth) * (s.max - s.min), s);
}

/** Keeps the thumbs in order: the min thumb never passes the max thumb, and the other way round. */
export function moveThumb(which: Thumb, value: number, lo: number, hi: number, s: SliderScale): [number, number] {
  const v = snapValue(value, s);
  return which === 'min' ? [Math.min(v, hi), hi] : [lo, Math.max(v, lo)];
}

/** One step up or down for the screen reader's increment / decrement. */
export function nudgeThumb(which: Thumb, dir: 1 | -1, lo: number, hi: number, s: SliderScale): [number, number] {
  return moveThumb(which, (which === 'min' ? lo : hi) + dir * s.step, lo, hi, s);
}

/** What a thumb reads out: its value with the unit, or "No min" / "No max" while at its end of the scale. */
export function thumbText(which: Thumb, value: number, s: SliderScale & { unit: string }): string {
  if (which === 'min' && value <= s.min) return 'No min';
  if (which === 'max' && value >= s.max) return 'No max';
  return `${value} ${s.unit}`;
}
