/** Most library photos are 3:2; used until a picture's real size is known. */
export const DEFAULT_PHOTO_RATIO = 1.5;

/** A picture taller than 4:5 is shown whole inside a 4:5 frame (bands at its sides), so a portrait photo never fills the screen. */
export const EXERCISE_PHOTO_MIN_RATIO = 4 / 5;

const known = (r: number | undefined): r is number => typeof r === 'number' && Number.isFinite(r) && r > 0;

/**
 * The frame of the exercise pictures, `width` wide. Each picture fills the width at its own shape (width / height in
 * `ratios`, undefined until it has loaded) and is never cropped; the frame is as high as the tallest one, so the height
 * stays the same while swiping between two pictures of different shapes.
 */
export function exerciseGalleryFrame(ratios: (number | undefined)[], width: number): { width: number; height: number } {
  const w = Number.isFinite(width) ? Math.max(1, Math.round(width)) : 1;
  const shapes = (ratios.length > 0 ? ratios : [undefined]).map((r) => Math.max(EXERCISE_PHOTO_MIN_RATIO, known(r) ? r : DEFAULT_PHOTO_RATIO));
  return { width: w, height: Math.max(1, Math.round(w / Math.min(...shapes))) };
}

/** What a screen reader calls picture `index` of `count`: the first of two is the start position, the second the end. */
export function exercisePhotoLabel(name: string | null, index: number, count: number): string {
  return `${name ?? 'Exercise'} ${count <= 1 ? 'photo' : index <= 0 ? 'start position' : 'end position'}`;
}

/** "1 of 2": read after the label. */
export function exercisePhotoPosition(index: number, count: number): string {
  const n = Math.max(1, count);
  return `${Math.min(n, Math.max(1, index + 1))} of ${n}`;
}
