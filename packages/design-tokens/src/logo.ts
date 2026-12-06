/**
 * The Sovafit logo: Luca's "Sova" owl (PO-approved 2026-11-28, round 4 redraw) and the drawn lowercase "sovafit"
 * wordmark. The owl is one continuous S + shield stroke, two brows that run from the ear tufts down to a V beak, and
 * the letters O and A as the eyes (S-O-V-A). Where strokes cross, the one underneath is cut by a 14-unit gap.
 *
 * This file is the one source of the geometry: the web, admin and mobile Logo components and scripts/generate-logo.ts
 * (app icons, favicons, splash, notification icon, logo images, packages/design-tokens/assets/*.svg) all use it. The
 * paths come from the round-4 build (sovafit-ops logo-concepts, round-4 folder, src/geometry.py), in its 1254-unit canvas.
 *
 * Two cuts:
 * - the full mark (LOGO_MARK), the iPhone app icon's S-O-V-A owl: used everywhere the logo is drawn 20 px tall or more
 *   (PO 2026-11-29, "use the iPhone app logo everywhere possible"; its O, V and A stay readable down to ~20 px);
 * - the tiny mark (LOGO_TINY_MARK), only below that, where the letters turn to mush: no letters, brows or over/under,
 *   heavier strokes, dot eyes and a small beak (the Android notification icon, the 16–18 pt lock-screen card). The
 *   16 px favicon is hand-pixelled from it (LOGO_FAVICON_PIXELS[16]); the 32 px favicon is the app icon itself.
 *
 * Single-colour: every part is drawn in one paint (`currentColor` in the components), so any one colour works.
 */

/** Width and height of the canvas the owl's coordinates live in. */
export const LOGO_CANVAS = 1254;

/** The full owl. Strokes: the S + shield at `stroke` (miter joins, butt caps), the O ring at `ringStroke`. */
export const LOGO_MARK = {
  /** The ink box (x0, y0, x1, y1). */
  box: [279.5, 173, 974, 1025] as const,
  /** The ink box plus 8 units of air, for drawing the mark on its own. */
  viewBox: '271.5 165 710.5 868',
  stroke: 60,
  ringStroke: 48,
  /** The over/under gap. */
  gap: 14,
  /** Both brows, filled (one shape: tufts, the notch between them, the beak tip). */
  brows:
    'M279.5 298 C311.5 367 381.7 419 450 450 C541 491 581.2 539.9 626.75 640 C672.3 539.9 712.5 491 803.5 450 C871.8 419 942 367 974 298 L974 470 L914 470 L914 446 C887.5 475 838.5 491 804.5 508 C709.5 558 661.5 652 626.75 768 C592 652 544 558 449 508 C415 491 366 475 339.5 446 L339.5 470 L279.5 470 Z',
  /** Centre line of the S + shield (stroked): bowl, middle bar, right side, the pointed bottom, up the left side. */
  sShield:
    'M511 203 A111 75 0 0 0 511 353 H800 A144 144 0 0 1 944 497 V671.62 A45 45 0 0 1 929.52 704.69 L626.75 984.17 L323.98 704.69 A45 45 0 0 1 309.5 671.62 V440',
  /** The part of the S that passes over the right brow (stroked at stroke + 2 × gap to cut the brow). */
  sCut: 'M680 353 H800 A144 144 0 0 1 944 497 V620',
  /** The S's top bar and its tapered swash end, filled. */
  swash: 'M508 173 H930 C898 207 869 233 811 233 H508 Z',
  /** The O (left eye), a stroked ring. */
  ring: { cx: 455, cy: 600, r: 69 },
  /** The A (right eye), filled even-odd (the counter is a hole). */
  a: 'M798.5 458 L888.5 686 L841.2 686 L834.88 670 L762.12 670 L755.8 686 L708.5 686 Z M798.5 577.84 L823.04 640 L773.96 640 Z',
} as const;

/** The tiny owl (below 20 px): the same S + shield centre line at a heavier stroke, solid tufts, dot eyes, a beak. */
export const LOGO_TINY_MARK = {
  box: [267.5, 161, 986, 1041.33] as const,
  viewBox: '257.5 151 738.5 900.33',
  stroke: 84,
  sShield: LOGO_MARK.sShield,
  swash: 'M508 161 H940 C906 201 875 245 811 245 H508 Z',
  /** The left ear tuft; the right one is its mirror image (`mirror`). */
  tuft: 'M267.5 292 C289.5 372 321.5 420 351.5 452 L351.5 500 L267.5 500 Z',
  mirror: 'matrix(-1 0 0 1 1253.5 0)',
  eyes: [
    [455, 600],
    [798.5, 600],
  ] as const,
  eyeR: 58,
  beak: 'M576.75 628 H676.75 L626.75 742 Z',
} as const;

/** The hand-pixelled favicons ('#' = mark pixel, '.' = tile), drawn on a rounded tile of corner `radius`. */
export const LOGO_FAVICON_PIXELS = {
  16: {
    radius: 3,
    rows: [
      '................',
      '....##########..',
      '...#########....',
      '.#.##........#..',
      '.#..#######.##..',
      '.##..#########..',
      '.##.........##..',
      '.##.##...##.##..',
      '.##.##...##.##..',
      '.##...###...##..',
      '.###...#...###..',
      '..###.....###...',
      '...###...###....',
      '....###.###.....',
      '.....#####......',
      '......###.......',
    ],
  },
  32: {
    radius: 6,
    rows: [
      '................................',
      '................................',
      '...........###############......',
      '.........###############........',
      '........##############..........',
      '.......####.....................',
      '....#..###.................#....',
      '....##..#############.....##....',
      '....###..###############.###....',
      '....###....#################....',
      '....###...............######....',
      '....###..................###....',
      '....###..................###....',
      '....###..................###....',
      '....###...##........##...###....',
      '....###..####......####..###....',
      '....###..####......####..###....',
      '....###...##..####..##...###....',
      '....###.......####.......###....',
      '....###........##........###....',
      '....####................####....',
      '.....####..............####.....',
      '......####............####......',
      '.......####..........####.......',
      '........####........####........',
      '.........####......####.........',
      '..........####....####..........',
      '...........####..####...........',
      '............########............',
      '.............######.............',
      '..............####..............',
      '................................',
    ],
  },
} as const;

/** Mask ids must be unique on a page: turn any string (e.g. React's useId) into a safe id prefix. */
export function logoUid(raw: string): string {
  return 'sova' + raw.replace(/[^A-Za-z0-9_-]/g, '');
}

type MarkSvgOptions = {
  /** Any SVG paint: a colour, `currentColor` or `url(#…)`. */
  fill: string;
  /** Prefix for the mask ids (unique per page). */
  uid?: string;
  /** A filter id applied to each layer (the shiny app icon's bevel). */
  layerFilter?: string;
  /** More <defs> content (gradients, filters). */
  extraDefs?: string;
};

/** The full owl as an SVG fragment (defs + groups) in the 1254 canvas. The eyes are cut where the brows pass over them
 *  and the right brow is cut where the S passes over it (masks), so it works on any background. */
export function logoMarkSvg({ fill, uid = 'm', layerFilter, extraDefs = '' }: MarkSvgOptions): string {
  const m = LOGO_MARK;
  const lf = layerFilter ? ` filter="url(#${layerFilter})"` : '';
  const c = LOGO_CANVAS;
  const maskRect = `maskUnits="userSpaceOnUse" x="0" y="0" width="${c}" height="${c}"><rect width="${c}" height="${c}" fill="#fff"/>`;
  return (
    `<defs><mask id="${uid}-eyecut" ${maskRect}<path d="${m.brows}" fill="#000" stroke="#000" stroke-width="${2 * m.gap}" stroke-linejoin="round"/></mask>` +
    `<mask id="${uid}-browcut" ${maskRect}<path d="${m.sCut}" fill="none" stroke="#000" stroke-width="${m.stroke + 2 * m.gap}"/></mask>${extraDefs}</defs>` +
    `<g mask="url(#${uid}-eyecut)"><g${lf}>` +
    `<circle cx="${m.ring.cx}" cy="${m.ring.cy}" r="${m.ring.r}" fill="none" stroke="${fill}" stroke-width="${m.ringStroke}"/>` +
    `<path d="${m.a}" fill="${fill}" fill-rule="evenodd"/></g></g>` +
    `<g${lf}><g mask="url(#${uid}-browcut)"><path d="${m.brows}" fill="${fill}"/></g>` +
    `<path d="${m.sShield}" fill="none" stroke="${fill}" stroke-width="${m.stroke}" stroke-linejoin="miter" stroke-miterlimit="10"/>` +
    `<path d="${m.swash}" fill="${fill}"/></g>`
  );
}

/** The tiny owl as an SVG fragment in the 1254 canvas (no masks or ids). */
export function logoTinyMarkSvg(fill: string): string {
  const t = LOGO_TINY_MARK;
  return (
    `<path d="${t.sShield}" fill="none" stroke="${fill}" stroke-width="${t.stroke}" stroke-linejoin="miter" stroke-miterlimit="10"/>` +
    `<path d="${t.swash}" fill="${fill}"/>` +
    `<path d="${t.tuft}" fill="${fill}"/><path d="${t.tuft}" transform="${t.mirror}" fill="${fill}"/>` +
    t.eyes.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="${t.eyeR}" fill="${fill}"/>`).join('') +
    `<path d="${t.beak}" fill="${fill}"/>`
  );
}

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
  { kind: 'path', paint: 'stroke', d: 'M206 0 V40' },
  { kind: 'circle', paint: 'fill', cx: 206, cy: -11.25, r: 4.85 },
  // t (stem with foot + crossbar)
  { kind: 'path', paint: 'stroke', d: 'M225 -12 V26.75 A9 9 0 0 0 234 35.75 H240' },
  { kind: 'path', paint: 'stroke', d: 'M218.75 4.25 H240' },
];

/** The wordmark as an SVG fragment in its own coordinates. */
export function logoWordSvg(color: string): string {
  return LOGO_WORD_PARTS.map((p) => {
    const paint =
      p.paint === 'stroke'
        ? `fill="none" stroke="${color}" stroke-width="${LOGO_WORD_STROKE}" stroke-linecap="butt" stroke-linejoin="miter"`
        : `fill="${color}"`;
    return p.kind === 'path' ? `<path d="${p.d}" ${paint}/>` : `<circle cx="${p.cx}" cy="${p.cy}" r="${p.r}" ${paint}/>`;
  }).join('');
}

/** Lockup layout: the owl 90 units tall (the wordmark's x-height is 40), 22 units of air before the wordmark, 6 of
 *  padding all round. The owl is optically centred on the word (PO 2026-11-28): its ink centre sits at y 9, a little
 *  above the middle of the word's ink (ascenders at about −16 to the baseline at 0…40, middle 12) because the pointed
 *  bottom carries less weight; so its point dips 14 below the baseline. The owl is taller than the word at both ends,
 *  so the box is still 90 + 2 × 6 tall and the wordmark keeps its x (the coach sidebar lines up on it). */
const LOCK_MARK_H = 90;
const LOCK_FOOT = 54;
const LOCK_GAP = 22;
const WORD_W = 244.25; // ink right edge of the wordmark (t crossbar at 240 + half the stroke)
const LOCK_PAD = 6;

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r5 = (n: number) => Math.round(n * 100000) / 100000;
const r2 = (n: number) => Math.round(n * 100) / 100;

function lockupLayout(box: readonly [number, number, number, number]) {
  const [x0, y0, x1, y1] = box;
  const s = LOCK_MARK_H / (y1 - y0);
  const wordX = r3((x1 - x0) * s + LOCK_GAP);
  const width = r2(wordX + WORD_W + 2 * LOCK_PAD);
  const height = LOCK_MARK_H + 2 * LOCK_PAD;
  return {
    viewBox: `${-LOCK_PAD} ${LOCK_FOOT - LOCK_MARK_H - LOCK_PAD} ${width} ${height}`,
    width,
    height,
    /** transform of the owl (1254 canvas) into the lockup */
    mark: `translate(${r3(-x0 * s)} ${r3(LOCK_FOOT - y1 * s)}) scale(${r5(s)})`,
    word: `translate(${wordX} 0)`,
  };
}

/**
 * The lockups (owl + wordmark), sized by height. `full` uses the full owl (20 px tall and up: every header, sign-in
 * page and email); `small` the tiny owl (only under 20 px tall). Components keep the width from `width : height`.
 */
export const LOGO_LOCKUP = {
  full: lockupLayout(LOGO_MARK.box),
  small: lockupLayout(LOGO_TINY_MARK.box),
} as const;

/** Logos drawn below this height (px / pt) use the tiny owl; at this height and up, the full S-O-V-A owl. */
export const LOGO_SMALL_BELOW = 20;

/** The lockup as an SVG fragment (no <svg> wrapper) in its viewBox. */
export function logoLockupSvg({ cut, mark, word, uid = 'L' }: { cut: 'full' | 'small'; mark: string; word: string; uid?: string }): string {
  const l = LOGO_LOCKUP[cut];
  const owl = cut === 'full' ? logoMarkSvg({ fill: mark, uid }) : logoTinyMarkSvg(mark);
  return `<g transform="${l.mark}">${owl}</g><g transform="${l.word}">${logoWordSvg(word)}</g>`;
}
