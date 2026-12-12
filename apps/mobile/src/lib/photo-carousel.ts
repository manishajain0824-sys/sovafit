/** The shape of a post's photo gallery: the frame follows the first photo, kept between 4:5 portrait and 1.91:1 landscape. */
export const CAROUSEL_MIN_RATIO = 4 / 5;
export const CAROUSEL_MAX_RATIO = 1.91;

/** Frame size for a carousel `width` wide, from the first photo's size (unknown size gives a square). */
export function carouselFrame(first: { width: number; height: number } | null | undefined, width: number): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const ok = first && Number.isFinite(first.width) && Number.isFinite(first.height) && first.width > 0 && first.height > 0;
  const ratio = ok ? Math.min(CAROUSEL_MAX_RATIO, Math.max(CAROUSEL_MIN_RATIO, first.width / first.height)) : 1;
  return { width: w, height: Math.max(1, Math.round(w / ratio)) };
}

/** The page a horizontal scroll offset is on, kept inside 0..count-1. */
export function carouselPage(offsetX: number, pageWidth: number, count: number): number {
  if (count <= 0 || !(pageWidth > 0) || !Number.isFinite(offsetX)) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(offsetX / pageWidth)));
}

/**
 * Frame for a gallery that may start with a card page. The frame is as tall as the tallest photo's own frame (so a tall
 * photo is never squashed by a short first page), and at least as tall as the card (`cardHeight`, 0 when none), so
 * nothing is cropped. With no card and one photo first this equals `carouselFrame` of the first photo when it is tallest.
 */
export function galleryFrame(
  images: { width: number; height: number }[],
  width: number,
  cardHeight = 0,
): { width: number; height: number } {
  const frames = images.map((img) => carouselFrame(img, width));
  const h = Math.max(1, Math.ceil(cardHeight) || 0, ...frames.map((f) => f.height));
  return { width: Math.max(1, Math.round(width)), height: images.length === 0 && !cardHeight ? Math.max(1, Math.round(width)) : h };
}
