import { breakpoints, colors, radius, space, tapTarget, type ColorToken } from '@caltracker/design-tokens';
import type { ColorValue } from 'react-native';
import { dynamicColor } from './dynamic-color';

export type Device = 'phone' | 'tablet';

/**
 * Every colour token, light and dark in one value (dynamic-color.ios.ts): iOS draws the right one for the current
 * appearance, so StyleSheets made at load time switch too. Components that need a plain string (SVG, gradients)
 * use `useTheme().colors`, which re-renders on a theme change.
 */
export const palette = Object.fromEntries(
  (Object.keys(colors.light) as ColorToken[]).map((k) => [k, dynamicColor(colors.light[k], colors.dark[k])]),
) as Record<ColorToken, ColorValue>;

/**
 * The logger's planned (not yet typed) numbers: secondary text, one step brighter in dark so they read at arm's
 * length in a gym (7.3 : 1 on the dark card; review, build 12). Light keeps the secondary text (6.6 : 1).
 */
export const PLANNED_DARK = '#BDB4AB';
export const plannedText = dynamicColor(colors.light.text2, PLANNED_DARK);

/**
 * A segmented control's selected segment (review, build 12): a solid light pill, near-white on light and ivory on dark,
 * with a dark label, so the choice reads at a glance in both themes. The other segments stay plain on the sand track.
 */
export const segmentOnFill = dynamicColor(colors.light.card, colors.dark.text);
export const segmentOnText = dynamicColor(colors.light.text, colors.dark.onSelected);

/** Text on an ink (dark: ivory) selected fill. Kept here so screens never write a raw colour. */
export const white = palette.onSelected;

export function deviceFor(width: number): Device {
  return width >= breakpoints.tablet ? 'tablet' : 'phone';
}

/** Widest a screen's column gets (phones use the full width; iPad keeps a readable column). */
export const contentMaxWidth = 480;

/** How far a custom pressable fades while pressed (the UI kit's buttons use the same). */
export const pressedOpacity = 0.75;

export { radius, space };

/** Sticker sizes and fades (reveal, sheet, zoo book). */
export const stickerTheme = {
  revealSize: { phone: 220, tablet: 280 },
  sheetSize: 200,
  landmarkSize: 64,
  summarySize: 72,
  burstScale: 1.35,
  burstOpacity: 0.9,
  scrimOpacity: 0.4,
  dimOpacity: 0.7,
  factOpacity: 0.85,
  pathDot: 12,
} as const;

/** The square exercise photo beside an exercise name. */
export const exerciseThumbSize = 40;

/** Height of each photo in the exercise info sheet (full width, cropped to fill). */
export const exercisePhotoHeight = tapTarget.logging * 4;


/**
 * Screen titles stop growing at this text size, so a one-word title ("Workouts") never breaks letter by letter on a
 * phone; body text keeps growing.
 */
export const TITLE_MAX_SCALE = 1.8;
