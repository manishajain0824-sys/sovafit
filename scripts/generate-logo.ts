// Generates every app icon, favicon, in-app logo image and the master SVGs from the one logo design.
//   pnpm --filter @caltracker/scripts exec tsx generate-logo.ts
// Re-run after changing the logo; commit the outputs. The geometry lives in packages/design-tokens/src/logo.ts
// ("Step Up" mark + drawn "sovafit" wordmark, PO 2026-11-28), shared with the Logo components.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  LOGO_LOCKUP,
  LOGO_MARK_PATH,
  LOGO_MARK_POINTS,
  LOGO_TILE_MARK,
  LOGO_TILE_RADIUS,
  LOGO_WORD_PARTS,
  LOGO_WORD_STROKE,
} from '../packages/design-tokens/src/logo';

// Brown tile, cream mark (5.25 : 1), near-black wordmark: the light theme's deep copper / ivory / obsidian.
const TILE = '#8E5030';
const MARK = '#F3E9DE';
const INK = '#171717';
// iOS 18+ appearances: Dark draws the mark on the system's dark backdrop (transparent tile), Tinted is greyscale
// (iOS tints the white mark itself).
const DARK_MARK = '#D49A73';
const TINT_MARK = '#FFFFFF';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

type MarkOptions = {
  /** Tile fill; null for a transparent background. */
  background: string | null;
  /** Corner radius of the tile in the 100-unit design (0 = square, for icons the OS masks itself). */
  radius: number;
  /** Where the mark sits: the standard cut, the bigger small-size cut (≤ 32 px), or the Android safe-zone fit. */
  cut: keyof typeof LOGO_TILE_MARK | 'android';
  /** Colour of the mark; null draws no mark (Android background layer). */
  color: string | null;
};

/**
 * Android adaptive icons show only a 66 dp circle of the 108 dp foreground (the rest can be masked away). The mark's
 * box is centred and scaled as large as possible with every corner at most 32 dp from the centre (1 dp inside).
 */
export function androidPlacement(): { x: number; y: number; scale: number } {
  const xs = LOGO_MARK_POINTS.map((p) => p[0]);
  const ys = LOGO_MARK_POINTS.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const far = Math.max(...LOGO_MARK_POINTS.map(([x, y]) => Math.hypot(x - cx, y - cy)));
  const scale = Math.floor((32 / 108 / (far / 100)) * 1000) / 1000;
  const round = (n: number) => Math.round(n * 100) / 100;
  return { x: round(50 - cx * scale), y: round(50 - cy * scale), scale };
}

/** The mark (on its tile) as an SVG string in a 100 × 100 box. */
export function markSvg({ background, radius, cut, color }: MarkOptions): string {
  const tile = background ? `<rect width="100" height="100"${radius ? ` rx="${radius}"` : ''} fill="${background}"/>` : '';
  const place = cut === 'android' ? androidPlacement() : LOGO_TILE_MARK[cut];
  const art = color
    ? `<g transform="translate(${place.x} ${place.y}) scale(${place.scale})"><path fill="${color}" d="${LOGO_MARK_PATH}"/></g>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${tile}${art}</svg>`;
}

/** The lockup (mark + drawn wordmark) as an SVG string. */
export function lockupSvg(markColor: string, wordColor: string): string {
  const { mark, word } = LOGO_LOCKUP;
  const parts = LOGO_WORD_PARTS.map((p) => {
    const paint =
      p.paint === 'stroke'
        ? `fill="none" stroke="${wordColor}" stroke-width="${LOGO_WORD_STROKE}" stroke-linecap="butt" stroke-linejoin="miter"`
        : `fill="${wordColor}"`;
    return p.kind === 'path' ? `<path d="${p.d}" ${paint}/>` : `<circle cx="${p.cx}" cy="${p.cy}" r="${p.r}" ${paint}/>`;
  }).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO_LOCKUP.viewBox}" role="img" aria-label="Sovafit">` +
    `<path fill="${markColor}" transform="translate(${mark.x} ${mark.y}) scale(${mark.scale})" d="${LOGO_MARK_PATH}"/>` +
    `<g transform="translate(${word.x} ${word.y})">${parts}</g></svg>`
  );
}

/** The master app-icon tile (packages/design-tokens/assets/logo-mark.svg), named for screen readers. */
export function masterMarkSvg(): string {
  return markSvg({ background: TILE, radius: LOGO_TILE_RADIUS, cut: 'standard', color: MARK }).replace(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="Sovafit">',
  );
}

export const OUTPUTS: { path: string; size: number; options: MarkOptions }[] = [
  // iOS masks the corners itself, so the icon is a full square with no transparency.
  { path: 'apps/mobile/assets/images/icon.png', size: 1024, options: { background: TILE, radius: 0, cut: 'standard', color: MARK } },
  // iOS 18+ Dark and Tinted home-screen appearances (app.json ios.icon): no tile, the system draws its own backdrop.
  { path: 'apps/mobile/assets/images/icon-dark.png', size: 1024, options: { background: null, radius: 0, cut: 'standard', color: DARK_MARK } },
  { path: 'apps/mobile/assets/images/icon-tinted.png', size: 1024, options: { background: null, radius: 0, cut: 'standard', color: TINT_MARK } },
  // Android adaptive icon: background layer + foreground inside the 66% safe zone + one-colour version.
  { path: 'apps/mobile/assets/images/android-icon-background.png', size: 512, options: { background: TILE, radius: 0, cut: 'standard', color: null } },
  { path: 'apps/mobile/assets/images/android-icon-foreground.png', size: 512, options: { background: null, radius: 0, cut: 'android', color: MARK } },
  { path: 'apps/mobile/assets/images/android-icon-monochrome.png', size: 432, options: { background: null, radius: 0, cut: 'android', color: TINT_MARK } },
  // Launch screen and welcome overlay: the rounded tile on the ivory (or obsidian) launch background.
  { path: 'apps/mobile/assets/images/splash-icon.png', size: 512, options: { background: TILE, radius: LOGO_TILE_RADIUS, cut: 'standard', color: MARK } },
  // Lock-screen card tile (LockCardWidget draws it at 16 pt): the small-size cut (React Native / iOS pick @2x/@3x).
  { path: 'apps/mobile/assets/images/logo-mark.png', size: 40, options: { background: TILE, radius: LOGO_TILE_RADIUS, cut: 'small', color: MARK } },
  { path: 'apps/mobile/assets/images/logo-mark@2x.png', size: 80, options: { background: TILE, radius: LOGO_TILE_RADIUS, cut: 'small', color: MARK } },
  { path: 'apps/mobile/assets/images/logo-mark@3x.png', size: 120, options: { background: TILE, radius: LOGO_TILE_RADIUS, cut: 'small', color: MARK } },
  // Update screen (update-gate.tsx, 112 pt): the cream mark alone, on the screen's own rounded copper square.
  { path: 'apps/mobile/assets/images/update-mark.png', size: 112, options: { background: null, radius: 0, cut: 'standard', color: MARK } },
  { path: 'apps/mobile/assets/images/update-mark@2x.png', size: 224, options: { background: null, radius: 0, cut: 'standard', color: MARK } },
  { path: 'apps/mobile/assets/images/update-mark@3x.png', size: 336, options: { background: null, radius: 0, cut: 'standard', color: MARK } },
  // Website: icon when saved to an iPhone home screen (iOS rounds it).
  { path: 'apps/web/src/app/apple-icon.png', size: 180, options: { background: TILE, radius: 0, cut: 'standard', color: MARK } },
];

/** Browser tab icons (Next serves app/icon.svg as the favicon): shown at 16–32 px, so the bigger small-size cut. */
export const FAVICONS = ['apps/web/src/app/icon.svg', 'apps/admin/src/app/icon.svg'];
export const FAVICON_OPTIONS: MarkOptions = { background: TILE, radius: LOGO_TILE_RADIUS, cut: 'small', color: MARK };

async function main() {
  console.log(`Android foreground scale ${androidPlacement().scale} (corners within 32 of the 33 dp safe circle)`);
  for (const { path, size, options } of OUTPUTS) {
    const out = join(root, path);
    mkdirSync(dirname(out), { recursive: true });
    await sharp(Buffer.from(markSvg(options)), { density: 72 * (size / 100) * 2 })
      .resize(size, size)
      .png({ compressionLevel: 9 })
      .toFile(out);
    console.log(`wrote ${path} (${size}px)`);
  }
  for (const path of FAVICONS) {
    writeFileSync(join(root, path), markSvg(FAVICON_OPTIONS) + '\n');
    console.log(`wrote ${path}`);
  }
  const assets = join(root, 'packages/design-tokens/assets');
  writeFileSync(join(assets, 'logo-mark.svg'), masterMarkSvg() + '\n');
  writeFileSync(join(assets, 'logo-lockup.svg'), lockupSvg(TILE, INK) + '\n');
  writeFileSync(join(assets, 'logo-lockup-dark.svg'), lockupSvg(MARK, MARK) + '\n');
  console.log('wrote packages/design-tokens/assets/logo-mark.svg, logo-lockup.svg, logo-lockup-dark.svg');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
