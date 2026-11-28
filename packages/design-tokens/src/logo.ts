/**
 * The Sovafit logo ("Step Up", refined cut R1, PO 2026-11-28): one forward-leaning peak rising from a single stair, and
 * the drawn lowercase "sovafit" wordmark. R1 over the first concept: the leg is an even 14 units wide (it tapered to
 * about 6), the riser is vertical so it reads as a step, the mark is bigger and optically centred in the tile, and the
 * lockup's mark sits on the wordmark's baseline. The one source of the geometry: the web, admin and mobile Logo
 * components, scripts/generate-logo.ts (app icons, favicons, logo images) and assets/logo-mark.svg all use it.
 *
 * Single-colour: the mark and the wordmark are plain shapes with one fill/stroke each, so any one colour works.
 */

/** The mark, in a 100 × 100 box (shape spans x 14–97, y 12–88). */
export const LOGO_MARK_VIEWBOX = '0 0 100 100';
export const LOGO_MARK_PATH = 'M14 88 L14 70 L38 70 L58 12 L97 60 L69 60 L60.05 48.99 L46.6 88Z';
/** The mark's corners (the same shape as LOGO_MARK_PATH), for fitting it into safe zones. */
export const LOGO_MARK_POINTS: readonly (readonly [number, number])[] = [
  [14, 88], [14, 70], [38, 70], [58, 12], [97, 60], [69, 60], [60.05, 48.99], [46.6, 88],
];

/** Where the mark sits on an app-icon tile (100-unit tile): translate(x y) scale(scale). Both cuts centre the mark's
 *  box, then nudge it 1 left and 1.5 up so it looks centred. `small` is the bigger cut for 32 px and below (favicons,
 *  the lock-screen card), where the standard cut gets too thin. */
export const LOGO_TILE_MARK = {
  standard: { x: 12.37, y: 15.5, scale: 0.66 },
  small: { x: 4.6, y: 8.5, scale: 0.8 },
} as const;
/** Corner radius of a rounded tile in the 100-unit box (iOS-like squircle approximation). */
export const LOGO_TILE_RADIUS = 22.4;

/** One drawn stroke or shape of the wordmark. `stroke` parts are drawn with LOGO_WORD_STROKE, butt caps, miter joins. */
export type LogoWordPart =
  | { kind: 'path'; d: string; paint: 'stroke' | 'fill' }
  | { kind: 'circle'; cx: number; cy: number; r: number; paint: 'stroke' | 'fill' };

export const LOGO_WORD_STROKE = 8.5;

/** "sovafit", drawn (no font needed). Its own coordinates: x-height 0–40, ascenders to about −16. The "i" sits 1.5 and
 *  the "t" 3 units further right than in the first concept (a touch more air before them). */
export const LOGO_WORD_PARTS: readonly LogoWordPart[] = [
  // s
  {
    kind: 'path',
    paint: 'stroke',
    d: 'M25.05 8.58125 A11.25 7.875 0 0 0 15 4.25 A11.25 7.875 0 0 0 3.75 12.125 A11.25 7.875 0 0 0 15 20 A11.25 7.875 0 0 1 26.25 27.875 A11.25 7.875 0 0 1 15 35.75 A11.25 7.875 0 0 1 4.95 31.41875',
  },
  // o
  { kind: 'circle', paint: 'stroke', cx: 57, cy: 20, r: 15.75 },
  // v
  { kind: 'path', paint: 'fill', d: 'M84 0 H93.18 L102 27.8 L110.82 0 H120 L106.59 40 H97.41 Z' },
  // a (bowl + stem)
  { kind: 'circle', paint: 'stroke', cx: 144, cy: 20, r: 15.75 },
  { kind: 'path', paint: 'stroke', d: 'M159.75 0 V40' },
  // f (stem with hook + crossbar)
  { kind: 'path', paint: 'stroke', d: 'M177.25 40 V-2.75 A9 9 0 0 1 186.25 -11.75 H194.25' },
  { kind: 'path', paint: 'stroke', d: 'M171 4.25 H192.25' },
  // i (stem + dot)
  { kind: 'path', paint: 'stroke', d: 'M206 0 V40' },
  { kind: 'circle', paint: 'fill', cx: 206, cy: -11.25, r: 4.85 },
  // t (stem with foot + crossbar)
  { kind: 'path', paint: 'stroke', d: 'M225 -12 V26.75 A9 9 0 0 0 234 35.75 H240' },
  { kind: 'path', paint: 'stroke', d: 'M218.75 4.25 H240' },
];

/**
 * The lockup (mark + wordmark): the mark at translate(0 −30.4) scale(0.8), so its foot (y 88) sits on the wordmark's
 * baseline (y 40), and the wordmark at translate(102 0). The viewBox is trimmed to the ink plus a little air
 * (x 11.2–342, y −20.8–40), so components can size it by height. Its aspect ratio (335 : 66) is also in the web and
 * admin ui.module.css (.logoLockup).
 */
export const LOGO_LOCKUP = {
  viewBox: '9 -22 335 66',
  width: 335,
  height: 66,
  mark: { x: 0, y: -30.4, scale: 0.8 },
  word: { x: 102, y: 0 },
} as const;
