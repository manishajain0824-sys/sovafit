// Generates every app icon, favicon, splash, notification icon, in-app logo image and the master SVGs from the one
// logo design.
//   pnpm --filter @caltracker/scripts exec tsx generate-logo.ts
// Re-run after changing the logo; commit the outputs. The geometry lives in packages/design-tokens/src/logo.ts
// (Luca's Sova owl, round-4 redraw + the drawn "sovafit" wordmark, PO 2026-11-28), shared with the Logo components.
// The shiny copper look of the app icon (pattern + bevel filter) is ported from the round-4 build (build.py,
// "shiny-luca"); sharp renders with librsvg, the same engine as that build's rsvg-convert.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  LOGO_FAVICON_PIXELS,
  LOGO_LOCKUP,
  LOGO_MARK,
  LOGO_TINY_MARK,
  logoLockupSvg,
  logoMarkSvg,
  logoTinyMarkSvg,
} from '../packages/design-tokens/src/logo';
import {
  EMAIL_HEADER_LOGO_HEIGHT,
  EMAIL_HEADER_LOGO_PATH,
  EMAIL_HEADER_LOGO_WIDTH,
  EMAIL_LOGO_HEIGHT,
  EMAIL_LOGO_PATH,
  EMAIL_LOGO_WIDTH,
} from '../packages/shared/src/email/brand';

// Tokens (packages/design-tokens/src/colors.ts)
export const COPPER = '#B8734F'; // brand: the mark on dark
export const DEEP = '#8E5030'; // light theme primary: the mark on light
export const IVORY = '#F3E9DE';
export const OBSIDIAN = '#171717';
const WHITE = '#FFFFFF';

const TILE = 1024;
/** iOS-like corner radius, for the rounded tiles (splash, favicon svg, lock-card mark). */
const TILE_RADIUS = 0.2237 * TILE;

type Box = readonly [number, number, number, number];

/** Fit a box (1254 canvas) into the 1024 tile: `h` tall, centred horizontally, its centre at `cy`. */
export function tileTransform(box: Box, h: number, cy: number): string {
  const [x0, y0, x1, y1] = box;
  const s = h / (y1 - y0);
  const tx = TILE / 2 - ((x0 + x1) / 2) * s;
  const ty = cy - ((y0 + y1) / 2) * s;
  return `translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${s.toFixed(5)})`;
}

/** The standard placement (73% of the tile, a hair above the middle, for the pointed bottom). */
const STANDARD = tileTransform(LOGO_MARK.box, 0.73 * TILE, 0.494 * TILE);
/** The shiny icon's placement (as Luca drew it: 75% of the tile, 2% above the middle). */
const SHINY = tileTransform(LOGO_MARK.box, 0.75 * TILE, 0.483 * TILE);
/** The tiny owl on its tile (80%, centred). */
const TINY = tileTransform(LOGO_TINY_MARK.box, 0.8 * TILE, 0.5 * TILE);

/**
 * Android adaptive icons show only a 66 dp circle of the 108 dp layer. The mark's box is centred and scaled so every
 * corner of it is at most 32 dp from the centre (1 dp inside the safe circle).
 */
export function androidTransform(box: Box = LOGO_MARK.box): string {
  const [x0, y0, x1, y1] = box;
  const halfDiag = Math.hypot(x1 - x0, y1 - y0) / 2;
  const s = ((32 / 108) * TILE) / halfDiag;
  return tileTransform(box, (y1 - y0) * s, TILE / 2);
}

export function svgDoc(body: string, viewBox = `0 0 ${TILE} ${TILE}`, label = 'Sovafit'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${label}">${body}</svg>\n`;
}

// --- the shiny copper app icon ("shiny-luca": matched to Luca's render) --------------------------------------------
const LUCA_BASE = '#DA6320';
/** Lighter / darker patches (cx, cy, r, kind) in the 1254 canvas, where Luca's render is lighter or darker. */
const LUCA_PATCHES: readonly (readonly [number, number, number, 'hi' | 'lo' | 'lo2'])[] = [
  [430, 205, 150, 'hi'], [560, 200, 110, 'hi'], [740, 320, 130, 'hi'], [395, 420, 110, 'hi'], [430, 830, 150, 'hi'],
  [830, 820, 150, 'hi'], [935, 470, 100, 'hi'], [735, 470, 90, 'hi'], [630, 615, 80, 'hi'],
  [790, 205, 140, 'lo'], [450, 320, 120, 'lo'], [310, 580, 150, 'lo'], [760, 570, 110, 'lo'], [900, 640, 90, 'lo'],
  [600, 960, 150, 'lo'], [630, 1030, 90, 'lo2'], [300, 700, 110, 'lo'], [520, 560, 70, 'lo'], [960, 300, 80, 'lo'],
];

function shinyDefs(): string {
  const pats = LUCA_PATCHES.map(([x, y, r, k]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#lp-${k})"/>`).join('');
  return (
    '<radialGradient id="lp-hi"><stop offset="0" stop-color="#FF9A52" stop-opacity="0.85"/><stop offset="1" stop-color="#FFA058" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="lp-lo"><stop offset="0" stop-color="#A63E06" stop-opacity="0.95"/><stop offset="1" stop-color="#A63E06" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="lp-lo2"><stop offset="0" stop-color="#7E2A02" stop-opacity="1"/><stop offset="1" stop-color="#7E2A02" stop-opacity="0"/></radialGradient>' +
    `<pattern id="cuL" patternUnits="userSpaceOnUse" x="0" y="0" width="1254" height="1254"><rect width="1254" height="1254" fill="${LUCA_BASE}"/>${pats}</pattern>` +
    // soft warm glow far out, deep dark halo close in, drop shadow down; emboss lit from the top-left; bright rim
    '<filter id="bevelL" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">' +
    '<feGaussianBlur in="SourceAlpha" stdDeviation="34" result="gl"/>' +
    '<feFlood flood-color="#E8661E" flood-opacity="0.05"/><feComposite in2="gl" operator="in" result="glow"/>' +
    '<feGaussianBlur in="SourceAlpha" stdDeviation="13" result="dsb"/>' +
    '<feOffset in="dsb" dx="-3" dy="15" result="dso"/>' +
    '<feFlood flood-color="#000" flood-opacity="1"/><feComposite in2="dso" operator="in" result="drop"/>' +
    '<feGaussianBlur in="SourceAlpha" stdDeviation="5" result="occ"/>' +
    '<feFlood flood-color="#020100" flood-opacity="0.9"/><feComposite in2="occ" operator="in" result="halo"/>' +
    '<feGaussianBlur in="SourceAlpha" stdDeviation="3.2" result="prof"/>' +
    '<feDiffuseLighting in="prof" surfaceScale="2.5" diffuseConstant="1" lighting-color="#fff" result="diff"><feDistantLight azimuth="225" elevation="58"/></feDiffuseLighting>' +
    '<feComposite in="SourceGraphic" in2="diff" operator="arithmetic" k1="0.55" k2="0.6" k3="0" k4="0" result="shaded"/>' +
    '<feSpecularLighting in="prof" surfaceScale="2.5" specularConstant="0.6" specularExponent="30" lighting-color="#FFC48E" result="spec"><feDistantLight azimuth="225" elevation="58"/></feSpecularLighting>' +
    '<feComposite in="spec" in2="SourceAlpha" operator="in" result="specIn"/>' +
    '<feComposite in="shaded" in2="specIn" operator="arithmetic" k1="0" k2="1" k3="0.3" k4="0" result="lit"/>' +
    '<feMorphology in="SourceAlpha" operator="erode" radius="3" result="er"/>' +
    '<feGaussianBlur in="er" stdDeviation="1.6" result="erb"/>' +
    '<feComposite in="SourceAlpha" in2="erb" operator="out" result="rimband"/>' +
    '<feFlood flood-color="#FFB070" flood-opacity="0.3"/><feComposite in2="rimband" operator="in" result="rim"/>' +
    '<feMerge result="body0"><feMergeNode in="lit"/><feMergeNode in="rim"/></feMerge>' +
    '<feComposite in="body0" in2="SourceAlpha" operator="in" result="body"/>' +
    '<feMerge><feMergeNode in="glow"/><feMergeNode in="drop"/><feMergeNode in="halo"/><feMergeNode in="body"/></feMerge>' +
    '</filter>'
  );
}

/** The near-black tile behind the shiny owl (lit from the top-left). */
const SHINY_BG =
  '<defs><radialGradient id="bgL" gradientUnits="userSpaceOnUse" cx="360" cy="260" r="1000">' +
  '<stop offset="0" stop-color="#171313"/><stop offset="0.55" stop-color="#0E0B0C"/><stop offset="1" stop-color="#060505"/>' +
  `</radialGradient></defs><rect width="${TILE}" height="${TILE}" fill="url(#bgL)"/>`;
/** Android's adaptive-icon background colour (the middle of the shiny tile). */
export const SHINY_TILE_COLOR = '#0E0B0C';

const shinyOwl = (transform: string) =>
  `<g transform="${transform}">${logoMarkSvg({ fill: 'url(#cuL)', uid: 'L2', layerFilter: 'bevelL', extraDefs: shinyDefs() })}</g>`;

/** The main app icon: the shiny copper owl on its near-black tile (full square; iOS rounds it). */
export const shinyIconSvg = () => svgDoc(SHINY_BG + shinyOwl(SHINY));

/** The app icon with iOS-like rounded corners drawn in (browser tabs, which don't round icons themselves). */
export const roundedShinyIconSvg = () =>
  svgDoc(
    `<clipPath id="tileR"><rect width="${TILE}" height="${TILE}" rx="${TILE_RADIUS.toFixed(1)}"/></clipPath>` +
      `<g clip-path="url(#tileR)">${SHINY_BG}${shinyOwl(SHINY)}</g>`,
  );

/** A flat owl on an optional square tile. */
const flatIconSvg = (fg: string, bg: string | null, transform = STANDARD) =>
  svgDoc((bg ? `<rect width="${TILE}" height="${TILE}" fill="${bg}"/>` : '') + `<g transform="${transform}">${logoMarkSvg({ fill: fg })}</g>`);

/** The tiny owl on a rounded tile (or alone). */
const tinyIconSvg = (fg: string, bg: string | null, transform = TINY) =>
  svgDoc(
    (bg ? `<rect width="${TILE}" height="${TILE}" rx="${TILE_RADIUS.toFixed(1)}" fill="${bg}"/>` : '') +
      `<g transform="${transform}">${logoTinyMarkSvg(fg)}</g>`,
  );

/** The mark alone, trimmed to its ink plus a little air. */
const markOnlySvg = (fg: string) => svgDoc(logoMarkSvg({ fill: fg }), LOGO_MARK.viewBox);
const tinyMarkOnlySvg = (fg: string) => svgDoc(logoTinyMarkSvg(fg), LOGO_TINY_MARK.viewBox);

/** A hand-pixelled favicon: whole-pixel rects on the rounded obsidian tile. */
export function pixelFaviconSvg(size: keyof typeof LOGO_FAVICON_PIXELS): string {
  const { rows, radius } = LOGO_FAVICON_PIXELS[size];
  const rects: string[] = [];
  rows.forEach((row, y) => {
    for (const m of row.matchAll(/#+/g)) rects.push(`<rect x="${m.index}" y="${y}" width="${m[0].length}" height="1"/>`);
  });
  return svgDoc(
    `<rect width="${size}" height="${size}" rx="${radius}" fill="${OBSIDIAN}"/><g fill="${COPPER}" shape-rendering="crispEdges">${rects.join('')}</g>`,
    `0 0 ${size} ${size}`,
  );
}

/** The lockup as a standalone SVG. */
export function lockupSvg(cut: 'full' | 'small', mark: string, word: string): string {
  return svgDoc(logoLockupSvg({ cut, mark, word }), LOGO_LOCKUP[cut].viewBox);
}

/** An .ico holding PNGs (every browser since IE Vista-era reads PNG entries). */
export function icoFromPngs(pngs: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt8(0, e + 2);
    header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

type Output = {
  path: string;
  /** Width in px; also the height unless `height` is set. */
  size: number;
  height?: number;
  /** Fill the transparent parts with this colour (an opaque image). */
  background?: string;
  svg: () => string;
  /** Round the corners (iOS-like) after rendering. */
  rounded?: boolean;
  /** Drop the alpha channel (the App Store icon must be opaque). */
  opaque?: boolean;
};

const M = 'apps/mobile/assets/images';
export const OUTPUTS: Output[] = [
  // iOS app icon: the shiny copper owl, a full opaque square (iOS masks the corners itself).
  { path: `${M}/icon.png`, size: 1024, svg: shinyIconSvg, opaque: true },
  // iOS 18+ Dark and Tinted home-screen appearances (app.json ios.icon): no tile, the system draws its own backdrop;
  // Dark is the shiny owl (opaque), Tinted the white owl (iOS tints it).
  { path: `${M}/icon-dark.png`, size: 1024, svg: shinyIconSvg, opaque: true },
  { path: `${M}/icon-tinted.png`, size: 1024, svg: () => flatIconSvg(WHITE, null) },
  // Android adaptive icon: the shiny tile as the background, the shiny owl inside the 66 dp safe circle, and a
  // one-colour version (Android 13 themed icons).
  { path: `${M}/android-icon-background.png`, size: 512, svg: () => svgDoc(SHINY_BG) },
  { path: `${M}/android-icon-foreground.png`, size: 512, svg: () => svgDoc(shinyOwl(androidTransform())) },
  { path: `${M}/android-icon-monochrome.png`, size: 432, svg: () => flatIconSvg(WHITE, null, androidTransform()) },
  // Launch screen: the rounded shiny icon on the ivory (or obsidian) launch background.
  { path: `${M}/splash-icon.png`, size: 512, svg: shinyIconSvg, rounded: true },
  // Android notification icon (expo-notifications): the tiny owl, white on transparent (Android tints it).
  { path: `${M}/notification-icon.png`, size: 96, svg: () => tinyIconSvg(WHITE, null) },
  // Lock-screen card (LockCardWidget, 16–18 pt): the tiny copper owl on its obsidian tile.
  { path: `${M}/logo-mark.png`, size: 40, svg: () => tinyIconSvg(COPPER, OBSIDIAN) },
  { path: `${M}/logo-mark@2x.png`, size: 80, svg: () => tinyIconSvg(COPPER, OBSIDIAN) },
  { path: `${M}/logo-mark@3x.png`, size: 120, svg: () => tinyIconSvg(COPPER, OBSIDIAN) },
  // Update screen (update-gate.tsx, 112 pt): the app icon itself (the screen rounds its corners).
  { path: `${M}/update-mark.png`, size: 112, svg: shinyIconSvg, opaque: true },
  { path: `${M}/update-mark@2x.png`, size: 224, svg: shinyIconSvg, opaque: true },
  { path: `${M}/update-mark@3x.png`, size: 336, svg: shinyIconSvg, opaque: true },
  // Website: icon when saved to an iPhone home screen (iOS rounds it).
  { path: 'apps/web/src/app/apple-icon.png', size: 180, svg: shinyIconSvg, opaque: true },
  // Emails (packages/shared/src/email/brand.ts): the light lockup on white at 2x its display size, a PNG on our own site
  // (email clients block SVG). Opaque, so a client's dark mode can't put the dark wordmark on a dark background.
  {
    path: `apps/web/public${EMAIL_LOGO_PATH}`,
    size: 2 * EMAIL_LOGO_WIDTH,
    height: 2 * EMAIL_LOGO_HEIGHT,
    svg: () => lockupSvg('full', DEEP, OBSIDIAN),
    background: WHITE,
  },
  // Email header (brand.ts): the dark lockup (copper owl, ivory wordmark) on a transparent background, shown on an
  // Obsidian band so it works in Light and Dark mail apps.
  {
    path: `apps/web/public${EMAIL_HEADER_LOGO_PATH}`,
    size: 2 * EMAIL_HEADER_LOGO_WIDTH,
    height: 2 * EMAIL_HEADER_LOGO_HEIGHT,
    svg: () => lockupSvg('full', COPPER, IVORY),
  },
  // Browser tabs (Next serves app/icon1.png, icon2.png): the app icon itself at 32 px (PO 2026-11-29: the iPhone app
  // logo everywhere; its S-O-V-A face still reads at 32). At 16 px the letters are mush, so 16 stays the hand-pixelled
  // tiny owl on the same obsidian tile.
  ...['apps/web/src/app', 'apps/admin/src/app'].flatMap((dir) => [
    { path: `${dir}/icon1.png`, size: 16, svg: () => pixelFaviconSvg(16) },
    { path: `${dir}/icon2.png`, size: 32, svg: roundedShinyIconSvg },
  ]),
];

/** SVG files written as they are. */
export const SVG_OUTPUTS: { path: string; svg: () => string }[] = [
  // Browser tabs at other sizes (Next serves app/icon.svg): the app icon, corners rounded.
  { path: 'apps/web/src/app/icon.svg', svg: roundedShinyIconSvg },
  { path: 'apps/admin/src/app/icon.svg', svg: roundedShinyIconSvg },
  // Master files (design-tokens/assets): the app icon, the flat / light / one-colour marks, the lockups.
  { path: 'packages/design-tokens/assets/logo-mark.svg', svg: shinyIconSvg },
  { path: 'packages/design-tokens/assets/logo-mark-flat.svg', svg: () => flatIconSvg(COPPER, OBSIDIAN) },
  { path: 'packages/design-tokens/assets/logo-mark-light.svg', svg: () => flatIconSvg(DEEP, IVORY) },
  { path: 'packages/design-tokens/assets/logo-mark-mono.svg', svg: () => markOnlySvg('#000000') },
  { path: 'packages/design-tokens/assets/logo-mark-tiny.svg', svg: () => tinyMarkOnlySvg(COPPER) },
  { path: 'packages/design-tokens/assets/logo-lockup.svg', svg: () => lockupSvg('full', DEEP, OBSIDIAN) },
  { path: 'packages/design-tokens/assets/logo-lockup-dark.svg', svg: () => lockupSvg('full', COPPER, IVORY) },
  { path: 'packages/design-tokens/assets/logo-lockup-small.svg', svg: () => lockupSvg('small', DEEP, OBSIDIAN) },
  { path: 'packages/design-tokens/assets/logo-lockup-dark-small.svg', svg: () => lockupSvg('small', COPPER, IVORY) },
];

/**
 * Render an SVG at exactly `size` px (`size` × `height` when given; the drawing is centred in that box, with
 * `background` around it, or transparent).
 */
export async function renderPng(
  svg: string,
  size: number,
  { rounded = false, opaque = false, height = size, background }: { rounded?: boolean; opaque?: boolean; height?: number | undefined; background?: string | undefined } = {},
): Promise<Buffer> {
  const vb = /viewBox="[\d.-]+ [\d.-]+ ([\d.]+) ([\d.]+)/.exec(svg);
  const width = vb ? Number(vb[1]) : TILE;
  const vbHeight = vb ? Number(vb[2]) : TILE;
  // Render at the density that fits the whole drawing into the box, then fit it (letterboxed, never cropped).
  const scale = Math.min(size / width, height / vbHeight);
  let img = sharp(Buffer.from(svg), { density: 72 * scale }).resize(size, height, {
    fit: 'contain',
    background: background ?? { r: 0, g: 0, b: 0, alpha: 0 },
  });
  if (background) img = sharp(await img.png().toBuffer()).flatten({ background });
  if (rounded) {
    const r = (TILE_RADIUS * size) / TILE;
    const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${r}" fill="#fff"/></svg>`;
    img = sharp(await img.png().toBuffer()).composite([{ input: Buffer.from(mask), blend: 'dest-in' }]);
  }
  if (opaque) img = img.removeAlpha();
  return img.png({ compressionLevel: 9 }).toBuffer();
}

async function main() {
  for (const { path, size, height, background, svg, rounded, opaque } of OUTPUTS) {
    const out = join(root, path);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, await renderPng(svg(), size, { rounded: rounded ?? false, opaque: opaque ?? false, height: height ?? size, background }));
    console.log(`wrote ${path} (${size}×${height ?? size}px)`);
  }
  for (const { path, svg } of SVG_OUTPUTS) {
    writeFileSync(join(root, path), svg());
    console.log(`wrote ${path}`);
  }
  // favicon.ico for browsers and tools that only ask for /favicon.ico: 16 = the hand-pixelled tiny owl, 32 = the app icon
  const ico = icoFromPngs([
    { size: 16, data: await renderPng(pixelFaviconSvg(16), 16) },
    { size: 32, data: await renderPng(roundedShinyIconSvg(), 32) },
  ]);
  for (const dir of ['apps/web/src/app', 'apps/admin/src/app']) {
    writeFileSync(join(root, dir, 'favicon.ico'), ico);
    console.log(`wrote ${dir}/favicon.ico`);
  }
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
