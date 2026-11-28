// Generates every app icon, favicon and in-app logo image from the one mark design.
// 2026-11-28 (PO): the brand is Sovafit and the mark's letter is an S. The client app keeps its own name
// (CalTracker) for now, so its home-screen icons and launch screen stay on the C (letter: 'C' below).
//   pnpm --filter @caltracker/scripts exec tsx generate-logo.ts
// Re-run after changing the mark; commit the outputs. The master drawing is
// packages/design-tokens/assets/logo-mark.svg (kept in sync by markSvg below and its test).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// 2026-11-23 (PO): the same mark in the theme's copper. The tile is the light-mode deep copper, the C and dot ivory
// (6.4 : 1 on the tile). Was lime #C8F169 with an ink C and a blue dot.
const TILE = '#8E5030';
const MARK = '#F3E9DE';
// iOS 18+ appearances: Dark draws the mark on the system's dark backdrop (transparent tile), Tinted is greyscale.
const DARK_MARK = '#D49A73';
const TINT_MARK = '#FFFFFF';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The letter drawn on the tile, with its finishing dot (120-unit design box, 16-unit round stroke). */
const LETTERS = {
  // Sovafit: two stacked elliptical arcs; the stroke ends bottom-left and the dot finishes it.
  S: { path: 'M81.8 35.8 A24 17 0 1 0 60 60 A24 17 0 1 1 53.8 93.4', dot: { cx: 38, cy: 76 } },
  // CalTracker: an almost-closed progress ring with the dot in its gap.
  C: { path: 'M84 36 A34 34 0 1 0 84 84', dot: { cx: 90, cy: 60 } },
} as const;

type MarkOptions = {
  /** Which letter: S (Sovafit) everywhere except the client app's own icons, which keep the C for now. */
  letter: keyof typeof LETTERS;
  /** Tile fill; null for a transparent background. */
  background: string | null;
  /** Corner radius of the tile in the 120-unit design (0 = square, for icons the OS masks itself). */
  radius: number;
  /** Shrinks the letter and dot towards the centre (1 = as designed); Android needs a safe zone. */
  scale: number;
  /** Colour of the letter; the dot is dropped when `dot` is false (one-colour icons). */
  ring: string;
  dot: boolean;
  /** The dot's colour (default: the same ivory as the letter). */
  dotColor?: string;
};

/** The mark as an SVG string in a 120 × 120 box. */
export function markSvg({ letter, background, radius, scale, ring, dot, dotColor = ring }: MarkOptions): string {
  const tile = background ? `<rect width="120" height="120" rx="${radius}" fill="${background}"/>` : '';
  const shape = LETTERS[letter];
  const art =
    `<path d="${shape.path}" fill="none" stroke="${ring}" stroke-width="16" stroke-linecap="round"/>` +
    (dot ? `<circle cx="${shape.dot.cx}" cy="${shape.dot.cy}" r="9" fill="${dotColor}"/>` : '');
  const t = (1 - scale) * 60;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">${tile}<g transform="translate(${t} ${t}) scale(${scale})">${art}</g></svg>`;
}

export const OUTPUTS: { path: string; size: number; options: MarkOptions }[] = [
  // iOS masks the corners itself, so the icon is a full square with no transparency.
  { path: 'apps/mobile/assets/images/icon.png', size: 1024, options: { letter: 'C', background: TILE, radius: 0, scale: 1, ring: MARK, dot: true } },
  // iOS 18+ Dark and Tinted home-screen appearances (app.json ios.icon): no tile, the system draws its own backdrop.
  { path: 'apps/mobile/assets/images/icon-dark.png', size: 1024, options: { letter: 'C', background: null, radius: 0, scale: 0.86, ring: DARK_MARK, dot: true } },
  { path: 'apps/mobile/assets/images/icon-tinted.png', size: 1024, options: { letter: 'C', background: null, radius: 0, scale: 0.86, ring: TINT_MARK, dot: true } },
  // Android adaptive icon: background layer + foreground inside the 66% safe zone + one-colour version.
  { path: 'apps/mobile/assets/images/android-icon-background.png', size: 512, options: { letter: 'C', background: TILE, radius: 0, scale: 0, ring: MARK, dot: false } },
  { path: 'apps/mobile/assets/images/android-icon-foreground.png', size: 512, options: { letter: 'C', background: null, radius: 0, scale: 0.62, ring: MARK, dot: true } },
  { path: 'apps/mobile/assets/images/android-icon-monochrome.png', size: 432, options: { letter: 'C', background: null, radius: 0, scale: 0.62, ring: MARK, dot: false } },
  // Launch screen: the rounded tile on the ivory (or obsidian) launch background.
  { path: 'apps/mobile/assets/images/splash-icon.png', size: 512, options: { letter: 'C', background: TILE, radius: 27, scale: 1, ring: MARK, dot: true } },
  // In-app logo next to the wordmark (React Native picks @2x/@3x by screen density).
  { path: 'apps/mobile/assets/images/logo-mark.png', size: 40, options: { letter: 'S', background: TILE, radius: 27, scale: 1, ring: MARK, dot: true } },
  { path: 'apps/mobile/assets/images/logo-mark@2x.png', size: 80, options: { letter: 'S', background: TILE, radius: 27, scale: 1, ring: MARK, dot: true } },
  { path: 'apps/mobile/assets/images/logo-mark@3x.png', size: 120, options: { letter: 'S', background: TILE, radius: 27, scale: 1, ring: MARK, dot: true } },
  // Website: icon when saved to an iPhone home screen (iOS rounds it).
  { path: 'apps/web/src/app/apple-icon.png', size: 180, options: { letter: 'S', background: TILE, radius: 0, scale: 1, ring: MARK, dot: true } },
];

async function main() {
  for (const { path, size, options } of OUTPUTS) {
    const out = join(root, path);
    mkdirSync(dirname(out), { recursive: true });
    await sharp(Buffer.from(markSvg(options)), { density: 72 * (size / 120) * 2 })
      .resize(size, size)
      .png({ compressionLevel: 9 })
      .toFile(out);
    console.log(`wrote ${path} (${size}px)`);
  }
  // Browser tab icons: the vector itself (Next serves app/icon.svg as the favicon) on the coach and admin sites.
  for (const path of ['apps/web/src/app/icon.svg', 'apps/admin/src/app/icon.svg']) {
    writeFileSync(join(root, path), markSvg({ letter: 'S', background: TILE, radius: 27, scale: 1, ring: MARK, dot: true }) + '\n');
    console.log(`wrote ${path}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
