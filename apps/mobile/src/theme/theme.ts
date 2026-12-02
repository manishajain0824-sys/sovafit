/**
 * Light and Dark rule: text must read in BOTH themes. The theme's text colours (ink/text, text2, a type role's default)
 * flip with the theme, so they only go on fills that follow the page (bg, card, fill and their tints). A fill that
 * keeps its lightness (copper brand, ivory brandDot, the dark photo card) or swaps it (selected, ink chips) takes its
 * listed on-colour instead (palette.onBrand on brandDot, onPrimary on primary, onSelected on selected…; see
 * contrast-guard/pairs.ts). CI enforces this: contrast-guard/pairs.test.ts checks every on-colour in both themes and
 * fails on a new fill without one, and contrast-guard/scan.test.ts reads every screen and fails when a text colour
 * meets its background below 4.5 : 1 (icons 3 : 1) in either theme. Reviewers check Dark mode screenshots too.
 */
import { breakpoints, colors, radius, space, type ColorToken } from '@caltracker/design-tokens';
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

/**
 * The centred column on an iPad (600 pt wide and up) for the screens that are made for it: the workout logger, its
 * summary and Today (ui-rules §1.5: feeds and forms ≤ 640–760). Other screens keep contentMaxWidth for now.
 */
export const tabletColumnMaxWidth = 720;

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
  scrimOpacity: 0.4,
  dimOpacity: 0.7,
  factOpacity: 0.85,
  pathDot: 12,
} as const;

/** The square exercise photo beside an exercise name. */
export const exerciseThumbSize = 40;


/**
 * Screen titles stop growing at this text size, so a one-word title ("Workouts") never breaks letter by letter on a
 * phone; body text keeps growing.
 */
export const TITLE_MAX_SCALE = 1.8;

// ---- Today (TD boards, build 13) ----------------------------------------------------------------------------

/**
 * Today's workout photo card: the plate photo on a near-black card that stays dark in Light too, so it reads as the
 * screen's one hero card. Its text and copper button use the Dark theme's values on both themes.
 */
export const photoCard = {
  bg: '#131211',
  text: colors.dark.text,
  text2: '#B5ABA1',
  copperText: colors.dark.copperText,
  primary: colors.dark.primary,
  onPrimary: colors.dark.onPrimary,
  track: '#3A3532',
  meter: colors.dark.meter,
  /** Left to right over the photo: the text side stays dark, the plate shows on the right. */
  scrim: 'linear-gradient(90deg, rgba(19, 18, 17, 0.92) 0%, rgba(19, 18, 17, 0.55) 48%, rgba(19, 18, 17, 0) 72%)',
} as const;

/**
 * Over Today's mountain photo: a fade into the page at the bottom (and a light veil at the top for the status bar),
 * plus, in Dark, a left-side fade so the greeting and the ivory date stay above 4.5 : 1 (TD1 review).
 */
export function todayHeroScrim(scheme: 'light' | 'dark'): string {
  const bg = scheme === 'dark' ? '23, 23, 23' : '243, 233, 222';
  const down = `linear-gradient(180deg, rgba(${bg}, ${scheme === 'dark' ? 0.35 : 0.2}) 0%, rgba(${bg}, 0) 22%, rgba(${bg}, 0) 64%, rgba(${bg}, 0.7) 84%, rgb(${bg}) 98%)`;
  return scheme === 'dark' ? `${down}, linear-gradient(90deg, rgba(23, 23, 23, 0.62) 0%, rgba(23, 23, 23, 0.45) 45%, rgba(23, 23, 23, 0) 75%)` : down;
}

/** The round header buttons over the photo: a soft veil instead of the sand fill. */
export const heroButtonFill = dynamicColor('rgba(255, 255, 255, 0.6)', 'rgba(255, 255, 255, 0.1)');
/** The date under the greeting: secondary text on the light sky, ivory over the dark photo (TD1 review). */
export const heroDateText = dynamicColor(colors.light.text2, colors.dark.text);

/** The rest day's drawn moon (no photo): its copper face and the faint rings around it. */
export function moonColors(scheme: 'light' | 'dark') {
  return scheme === 'dark'
    ? { from: colors.dark.copperText, to: '#6B3B22', toOpacity: 1, ring1: 'rgba(212, 154, 115, 0.12)', ring2: 'rgba(212, 154, 115, 0.18)', opacity: 0.85 }
    : { from: '#D9A27E', to: colors.light.brand, toOpacity: 0.6, ring1: 'rgba(142, 80, 48, 0.10)', ring2: 'rgba(142, 80, 48, 0.14)', opacity: 0.7 };
}

/** Which colour token fills a locked sticker's silhouette (zoo book): `line`, ≥ 3 : 1 on `bg` and `card` in both themes. */
export const LOCKED_SILHOUETTE_TOKEN = 'line' satisfies ColorToken;
export const lockedSilhouette = palette[LOCKED_SILHOUETTE_TOKEN];

// ---- Legends and dinosaurs (approved mockup, 2026-11-24) ----------------------------------------------------

/**
 * The Legend tier's gold: the ring round an earned Legend and its LEGEND tag (≥ 3 : 1 on the page and cards in both
 * themes; the tag's #171717 text is 4.6 : 1 on the light gold and 9.1 : 1 on the dark one).
 */
export const legendGold = dynamicColor('#A67A26', '#E0B25A');
export const onLegendGold = '#171717';
/** The DINO tag: the theme's copper button colours. */
export const dinoTag = palette.primary;
export const onDinoTag = palette.onPrimary;
/** The LEGEND and DINO tags' lettering: heavy, slightly spaced capitals. */
export const tierTagText = { fontWeight: '800', letterSpacing: 0.5 } as const;

// ---- Sticker reveal motion ("A, Pop", approved prototype, 2026-11-28) -------------------------------------------

/**
 * The reveal screen is dark in both themes, so its sparkles, glows and rings use the Dark theme's copper, ivory and
 * Legend gold (plain strings, for the SVG glows). Keys are reveal-motion.ts's colour roles. No pink (PO rule).
 */
export const revealColors = {
  copper: colors.dark.brand,
  copperLight: colors.dark.copperText,
  ivory: colors.dark.brandDot,
  sand: '#E8D8C8',
  gold: '#E0B25A',
  goldLight: '#E8C77F',
  goldDeep: '#A67A26',
  dust: 'rgba(166, 157, 148, 0.55)',
  /** The landmark postmark's inner ring. */
  postmarkInner: 'rgba(212, 154, 115, 0.6)',
} as const;

/** The soft round glows behind the sticker: [colour, opacity, where it stops (0 to 1 of the radius)]. */
export const revealGlows = {
  glow: [['#B8734F', 0.55, 0], ['#7A4E36', 0.35, 0.42], ['#7A4E36', 0, 0.7]],
  halo: [['#5EEAD4', 0.42, 0], ['#9CBAD0', 0.3, 0.38], ['#9CBAD0', 0, 0.68]],
  goldGlow: [['#E0B25A', 0.55, 0], ['#A67A26', 0.28, 0.45], ['#A67A26', 0, 0.7]],
} as const satisfies Record<string, readonly (readonly [string, number, number])[]>;

/** The past-workout picker's small "Changed" tag tint: the warning tint, a step lighter in dark so it reads on the card
 * (its warning-copper "Changed" is 4.6 : 1; #4A3A2C was 4.49, contrast scan). */
export const changedTint = dynamicColor(colors.light.warningBg, '#47382A');
