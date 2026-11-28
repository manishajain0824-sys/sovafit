/**
 * The Sovafit logo ("Step Up", PO, 2026-11-28): one forward-leaning peak with a single stair cut into its rising edge,
 * and the drawn lowercase "sovafit" wordmark. The one source of the geometry: the web, admin and mobile Logo
 * components, scripts/generate-logo.ts (app icons, favicons, logo images) and assets/logo-mark.svg all use it.
 *
 * Single-colour: the mark and the wordmark are plain shapes with one fill/stroke each, so any one colour works.
 */

/** The mark, in a 100 × 100 box (shape spans x 4–97, y 12–88). */
export const LOGO_MARK_VIEWBOX = '0 0 100 100';
export const LOGO_MARK_PATH = 'M4 88 L22 70 L38 70 L58 12 L97 60 L69 60 L58 46 L34 88Z';

/** Where the mark sits on an app-icon tile (100-unit tile): the standard cut, and the bigger "small-size" cut that
 *  stays legible at 32 px and below (favicons). */
export const LOGO_TILE_MARK = { standard: { offset: 20, scale: 0.6 }, small: { offset: 12, scale: 0.76 } } as const;
/** Corner radius of a rounded tile in the 100-unit box (iOS-like squircle approximation). */
export const LOGO_TILE_RADIUS = 22.4;

/** One drawn stroke or shape of the wordmark. `stroke` parts are drawn with LOGO_WORD_STROKE, butt caps, miter joins. */
export type LogoWordPart =
  | { kind: 'path'; d: string; paint: 'stroke' | 'fill' }
  | { kind: 'circle'; cx: number; cy: number; r: number; paint: 'stroke' | 'fill' };

export const LOGO_WORD_STROKE = 8.5;

/** "sovafit", drawn (no font needed). Its own coordinates: x-height 0–40, ascenders to about −16. */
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
  { kind: 'path', paint: 'stroke', d: 'M204.5 0 V40' },
  { kind: 'circle', paint: 'fill', cx: 204.5, cy: -11.25, r: 4.85 },
  // t (stem with foot + crossbar)
  { kind: 'path', paint: 'stroke', d: 'M222 -12 V26.75 A9 9 0 0 0 231 35.75 H237' },
  { kind: 'path', paint: 'stroke', d: 'M215.75 4.25 H237' },
];

/**
 * The lockup (mark + wordmark) as designed: the mark at translate(0 −28) scale(0.8), the wordmark at translate(102 0).
 * The viewBox is trimmed to the ink (x 3–340, y −20–44), so components can size it by height.
 */
export const LOGO_LOCKUP = {
  viewBox: '2 -20 340 64',
  width: 340,
  height: 64,
  mark: { x: 0, y: -28, scale: 0.8 },
  word: { x: 102, y: 0 },
} as const;
