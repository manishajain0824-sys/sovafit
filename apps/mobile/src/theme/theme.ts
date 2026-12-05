import { breakpoints, colors, radius, space, type ColorToken } from '@caltracker/design-tokens';
import type { ColorValue } from 'react-native';
import { dynamicColor } from './dynamic-color';
import { DARK_PAGE_RGB, REFRESH_DARK, REFRESH_EXTRA_DARK as XD } from './dark-refresh';
import { PAGE_RGB, REFRESH_EXTRA, REFRESH_LIGHT } from './light-refresh';

export type Device = 'phone' | 'tablet';

/**
 * Every colour token, light and dark in one value (dynamic-color.ios.ts): iOS draws the right one for the current
 * appearance, so StyleSheets made at load time switch too. Components that need a plain string (SVG, gradients)
 * use `useTheme().colors`, which re-renders on a theme change.
 */
export const palette = Object.fromEntries(
  (Object.keys(colors.light) as ColorToken[]).map((k) => [k, dynamicColor(colors.light[k], colors.dark[k], REFRESH_LIGHT[k], REFRESH_DARK[k])]),
) as Record<ColorToken, ColorValue>;

// ---- Light- and dark-theme refresh colours (light-refresh.ts, dark-refresh.ts) -----------------------------------
// Each is exactly today's colour while the refreshes are off; the light refresh changes only its light half, the dark
// refresh only its dark half.

/** Key cards (today's workout card, day tiles, the done card) and inputs: the card colour; white in the refresh. */
export const elevatedFill = dynamicColor(colors.light.card, colors.dark.card, REFRESH_EXTRA.elevated, XD.elevated);
/** Bottom sheets and menus: the page colour; the card colour in the refresh, so chips and the close button read on it. */
export const sheetFill = dynamicColor(colors.light.bg, colors.dark.bg, REFRESH_LIGHT.card, XD.elevated);
/**
 * The ⋯ menu: a darker sheet (Light: the sand fill; Dark: the page colour, one step darker in the dark refresh) under
 * lighter row cards, so the cards are seen in both themes. (`sheetFill` is the card colour in the light refresh, so the
 * rows vanished into it.)
 */
export const menuSheetFill = dynamicColor(colors.light.fill, colors.dark.bg, colors.light.fill, REFRESH_DARK.bg);
/** The ⋯ menu's row cards: the card colour (white-ish in the light refresh, lifted charcoal in Dark). */
export const menuRowFill = dynamicColor(colors.light.card, colors.dark.card, REFRESH_LIGHT.card, REFRESH_DARK.card);
/** Day tiles (Workouts' week, Food's days): the card colour; white in the light refresh; the standard card in the dark. */
export const tileFill = dynamicColor(colors.light.card, colors.dark.card, REFRESH_EXTRA.elevated, REFRESH_DARK.card);
/** Text fields and set boxes: the card colour; white in the light refresh (its outline stays `line`, 4.2 : 1); a
 * near-page fill in the dark refresh (inside the 3 : 1 `line` edge). */
export const inputFill = dynamicColor(colors.light.card, colors.dark.card, REFRESH_EXTRA.elevated, XD.input);
/** Secondary pills (Swap, Preview, History, Skip) while a refresh is on: white in the light one, charcoal in the dark. */
export const pillFill = dynamicColor(colors.light.card, colors.dark.card, REFRESH_EXTRA.elevated, XD.pill);
/** A screen's feature card (Strength on You, the food total on Food): the card colour; charcoal in the refresh. */
export const featureFill = dynamicColor(colors.light.card, colors.dark.card, REFRESH_EXTRA.feature, XD.feature);
/** Main text on a feature card. */
export const onFeature = dynamicColor(colors.light.text, colors.dark.text, REFRESH_EXTRA.onFeature, XD.onFeature);
/** Secondary text on a feature card. */
export const onFeature2 = dynamicColor(colors.light.text2, colors.dark.text2, REFRESH_EXTRA.onFeature2, XD.onFeature2);
/** Orange words on a feature card (today copper text; light orange on charcoal in the refresh, 7.0 : 1). */
export const orangeOnFeature = dynamicColor(colors.light.copperText, colors.dark.copperText, REFRESH_EXTRA.orangeOnFeature, XD.orangeOnFeature);
/** Graphic marks on a feature card (bars, icons): brand; light orange in the refresh. */
export const markOnFeature = dynamicColor(colors.light.brand, colors.dark.brand, REFRESH_EXTRA.orangeOnFeature, colors.dark.brand);
/** Small buttons with a white label (+ Add meal, + Log, Undo, Send): primary; burnt orange in the refresh (5.8 : 1). */
export const smallPrimary = dynamicColor(colors.light.primary, colors.dark.primary, REFRESH_EXTRA.smallPrimary, XD.smallPrimary);
/** A switch that is on: the ink track and a page-coloured knob; bright orange with a white knob in the refresh. */
export const switchOnTrack = dynamicColor(colors.light.ink, colors.dark.ink, REFRESH_LIGHT.primary, REFRESH_DARK.primary);
export const switchOnKnob = dynamicColor(colors.light.bg, colors.dark.bg, REFRESH_EXTRA.elevated, REFRESH_DARK.text);
/** A progress track on a feature card: the sand fill; a dark track on the charcoal card in the refresh. */
export const trackOnFeature = dynamicColor(colors.light.fill, colors.dark.fill, '#3A3532', XD.track);
/** Notifications' switches (ink track, page-coloured knob in both themes and the light refresh): button copper with a light knob in the dark refresh. */
export const inkSwitchTrack = dynamicColor(colors.light.ink, colors.dark.ink, REFRESH_LIGHT.ink, REFRESH_DARK.primary);
export const inkSwitchKnob = dynamicColor(colors.light.onSelected, colors.dark.onSelected, REFRESH_LIGHT.onSelected, REFRESH_DARK.text);
/** Progress tracks (streak bars, meters): the sand fill; a warmer track in the refresh. */
export const trackFill = dynamicColor(colors.light.fill, colors.dark.fill, REFRESH_EXTRA.track, XD.track);
/** Primary buttons while pressed: today's primary (the press sinks the button); deep copper in the dark refresh. */
export const primaryPressed = dynamicColor(colors.light.primary, colors.dark.primary, REFRESH_LIGHT.primary, XD.primaryPressed);

/**
 * A selected chip, filter, day tile or segment: the ink (light) / ivory (dark) fill with its contrasting label, as
 * today and in the light refresh; in the dark refresh a restrained copper tint with a copper hairline and a light label.
 * (The `selected` token itself stays ivory in Dark for the marks that use it: body-map numbers, the reaction name.)
 */
export const chipOnFill = dynamicColor(colors.light.selected, colors.dark.selected, REFRESH_LIGHT.selected, XD.selectedTint);
export const chipOnEdge = dynamicColor(colors.light.selected, colors.dark.selected, REFRESH_LIGHT.selected, XD.selectedEdge);
export const chipOnText = dynamicColor(colors.light.onSelected, colors.dark.onSelected, REFRESH_LIGHT.onSelected, REFRESH_DARK.text);
/** The same for the chips that are ink-filled when selected (ink and today's/the light refresh's ink stay as they are). */
export const inkChipFill = dynamicColor(colors.light.ink, colors.dark.ink, REFRESH_LIGHT.ink, XD.selectedTint);
/** Their edge: the outline they already have (`line`); copper in the dark refresh. */
export const inkChipEdge = dynamicColor(colors.light.line, colors.dark.line, REFRESH_LIGHT.line, XD.selectedEdge);
/** chipOnText for the chips whose label is the page colour today (metric and flag sheets): same idea, light in the dark refresh. */
export const chipOnPageText = dynamicColor(colors.light.bg, colors.dark.bg, REFRESH_LIGHT.bg, REFRESH_DARK.text);
/** The ring round the current set or exercise in the logger: the text colour (ivory in Dark); copper in the dark refresh. */
export const currentEdge = dynamicColor(colors.light.text, colors.dark.text, REFRESH_LIGHT.text, XD.selectedEdge);

/** An unselected sheet chip's edge (metric and flag sheets): none today and in the light refresh; the 1 px secondary
 * edge in the dark refresh, as Community's filters, so the charcoal chip reads on the elevated sheet. */
export const chipOffEdge = dynamicColor('transparent', 'transparent', 'transparent', XD.outline);

/**
 * The logger overview's top stage (dark in both themes today: near-black with an ivory "Back to your sets" pill and an
 * ivory bar). In the dark refresh that near-black vanished into the page: the stage is the elevated charcoal (with a
 * copper hairline under it, lift-free), the button is button copper and the bar the copper mark on a track.
 */
export const overviewStage = dynamicColor(colors.light.onBrand, colors.dark.onBrand, REFRESH_LIGHT.onBrand, XD.elevated);
export const overviewButton = dynamicColor(colors.light.brandDot, colors.dark.brandDot, REFRESH_LIGHT.brandDot, REFRESH_DARK.primary);
export const overviewButtonText = dynamicColor(colors.light.onBrand, colors.dark.onBrand, REFRESH_LIGHT.onBrand, REFRESH_DARK.onPrimary);
export const overviewTrack = dynamicColor(colors.light.text2, colors.dark.text2, REFRESH_LIGHT.text2, XD.track);
export const overviewBar = dynamicColor(colors.light.brandDot, colors.dark.brandDot, REFRESH_LIGHT.brandDot, REFRESH_DARK.brand);

/**
 * The logger's planned (not yet typed) numbers: secondary text, one step brighter in dark so they read at arm's
 * length in a gym (7.3 : 1 on the dark card; review, build 12). Light keeps the secondary text (6.6 : 1).
 */
export const PLANNED_DARK = '#BDB4AB';
export const plannedText = dynamicColor(colors.light.text2, PLANNED_DARK, REFRESH_LIGHT.text2, PLANNED_DARK);

/**
 * A caption on a green link card (Metrics' Connect Apple Health; successBg): the secondary text, one step brighter in
 * dark (the dark secondary text there is only 4.44 : 1; design review of #174). Checked in tint-caption.test.ts.
 */
export const tintCaption = dynamicColor(colors.light.text2, PLANNED_DARK);

/**
 * A segmented control's selected segment (review, build 12): a solid light pill, near-white on light and ivory on dark,
 * with a dark label, so the choice reads at a glance in both themes. The other segments stay plain on the sand track.
 */
export const segmentOnFill = dynamicColor(colors.light.card, colors.dark.text, REFRESH_EXTRA.elevated, XD.selectedTint);
/** The selected segment's edge where it has one (Profile's units): the fill itself; copper in the dark refresh. */
export const segmentOnEdge = dynamicColor(colors.light.card, colors.dark.text, REFRESH_EXTRA.elevated, XD.selectedEdge);
export const segmentOnText = dynamicColor(colors.light.text, colors.dark.onSelected, colors.light.text, REFRESH_DARK.text);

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
  // The dark refresh: the elevated charcoal with a copper hairline (lift('feature')), so it doesn't sink into the page.
  bg: dynamicColor('#131211', '#131211', REFRESH_EXTRA.feature, XD.feature),
  text: dynamicColor(colors.dark.text, colors.dark.text, REFRESH_EXTRA.onFeature),
  text2: '#B5ABA1',
  copperText: dynamicColor(colors.dark.copperText, colors.dark.copperText, REFRESH_EXTRA.orangeOnFeature),
  // The refresh: the bright orange "Start workout" with a white 19 pt label (large text, 3.5 : 1).
  // The dark refresh: button copper with a light label (4.6 : 1 at any size).
  primary: dynamicColor(colors.dark.primary, colors.dark.primary, REFRESH_LIGHT.primary, REFRESH_DARK.primary),
  onPrimary: dynamicColor(colors.dark.onPrimary, colors.dark.onPrimary, REFRESH_LIGHT.onPrimary, REFRESH_DARK.onPrimary),
  track: '#3A3532',
  /** The Swap pill's edge: the muted text today and in the light refresh; the field edge in the dark refresh (1 px). */
  swapEdge: dynamicColor('#B5ABA1', '#B5ABA1', undefined, REFRESH_DARK.line),
  meter: dynamicColor(colors.dark.meter, colors.dark.meter, REFRESH_LIGHT.primary),
} as const;

// ---- Workout photos (the head coach's gym photos on the workout cards, Dec 2026) --------------------------------
// The photo fills the card's right 60% at (near) full strength. Over it, in the card's own colour: a short left-to-right
// fade (opaque behind the text column, clear by about 70% of the card) and a soft radial veil behind the title block
// (top left, as tall as the title block). Measured on all eight photos (the worst pixel each text line can sit on,
// Light, Dark and both refreshes, cards 230–360 pt tall): every text line stays at least 4.5 : 1, except Today's title
// in the dark refresh (4.3 : 1, large text), with a soft glow in the card colour behind titles. The cards keep muted
// text to the left 45% and titles to the left 64% of their text column (Today: overline 55%, title 70%, counts 56%).

/** One photo treatment. `fade`: [stop % of the card width, card colour alpha]; `veil`: the title block's veil alpha. */
export type PhotoLook = {
  width: `${number}%`;
  opacity: number;
  fade: ReadonlyArray<readonly [number, number]>;
  veil: number;
  /** A small card (Today's done row): use the photo's compactDarkOpacity in Dark, if it has one. */
  compact?: boolean;
};

const DAY_FADE = [[0, 1], [48.6, 1], [56.9, 0.6], [63.9, 0.2], [70.8, 0], [100, 0]] as const;

/** Workouts' day card: full strength in Dark (pale photos toned down per photo, workout-photos.ts), 90% in Light. */
export const dayCardPhoto = {
  dark: { width: '60%', opacity: 1, fade: DAY_FADE, veil: 0.7 },
  light: { width: '60%', opacity: 0.9, fade: DAY_FADE, veil: 0.6 },
} as const satisfies Record<'light' | 'dark', PhotoLook>;

/** Today's workout card (dark in both themes): the same photo, its fade starting under its wider meta row, and a
 * fuller veil behind its larger, wider title. */
export const heroCardPhoto: PhotoLook = { width: '60%', opacity: 1, fade: [[0, 1], [55.6, 1], [62.5, 0.6], [69.4, 0.2], [76.4, 0], [100, 0]], veil: 1 };

/**
 * Today's done row ("Knee strengthening done · 21 of 21 sets · View log ›"): a shorter card (about 90–160 pt). The sets
 * line and View log keep to DONE_TEXT_EDGE of the card width, on the solid card colour (the fade is opaque to there,
 * clear by 80%). The title runs on to DONE_TITLE_EDGE so a name like "Knee strengthening" stays on one line, over the
 * #198 title veil (the Workouts card's strength) and its glow. The photo box is the right 45%: cover-fitted to the
 * box's width it is cropped top and bottom about evenly, so its subject (about 60% across, 40% down) lands near 82%
 * across. `compact`: photos too bright for so small a card are toned down a little more in Dark (compactDarkOpacity).
 */
const DONE_TEXT_EDGE_PCT = 62;
export const DONE_TEXT_EDGE = DONE_TEXT_EDGE_PCT / 100;
export const DONE_TITLE_EDGE = 0.74;
const DONE_FADE = [[0, 1], [DONE_TEXT_EDGE_PCT, 1], [68, 0.6], [74, 0.2], [80, 0], [100, 0]] as const;
export const doneRowPhoto = {
  dark: { width: '45%', opacity: 1, fade: DONE_FADE, veil: dayCardPhoto.dark.veil, compact: true },
  light: { width: '45%', opacity: 0.9, fade: DONE_FADE, veil: dayCardPhoto.light.veil, compact: true },
} as const satisfies Record<'light' | 'dark', PhotoLook>;

/** The colour under a Workouts day card's photo (the photo fades into it): the elevated fill while to do, the card colour once done. */
export function dayCardColor(t: { scheme: 'light' | 'dark'; refresh: boolean; darkRefresh: boolean }, done: boolean): string {
  if (t.refresh) return done ? REFRESH_LIGHT.card : REFRESH_EXTRA.elevated;
  if (t.darkRefresh) return done ? REFRESH_DARK.card : XD.elevated;
  return colors[t.scheme].card;
}

/** Today's workout card colour as a plain string (photoCard.bg). */
export function heroCardColor(refresh: boolean, darkRefresh: boolean): string {
  return darkRefresh ? XD.feature : refresh ? REFRESH_EXTRA.feature : '#131211';
}

function rgbOf(card: string): string {
  const n = parseInt(card.slice(1, 7), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

/** The card-wide left-to-right CSS fade in a card colour ('#RRGGBB'), opaque at the left. */
export function photoFade(card: string, look: PhotoLook): string {
  const rgb = rgbOf(card);
  return `linear-gradient(90deg, ${look.fade.map(([at, a]) => `rgba(${rgb}, ${a}) ${at}%`).join(', ')})`;
}

/** The soft veil behind the title block: an ellipse from the card's top-left corner, even to 60% of the way out, gone by 85%. */
export function photoVeil(card: string, look: PhotoLook): string {
  const rgb = rgbOf(card);
  const a = look.veil;
  return `radial-gradient(ellipse farthest-corner at 0% 0%, rgba(${rgb}, ${a}) 0%, rgba(${rgb}, ${a}) 60%, rgba(${rgb}, 0) 85%)`;
}

/** A soft glow in the card colour behind a title over the photo (decoration on top of the measured contrast). */
export function photoTitleGlow(card: string): { textShadowColor: string; textShadowRadius: number; textShadowOffset: { width: number; height: number } } {
  return { textShadowColor: `rgba(${rgbOf(card)}, 0.9)`, textShadowRadius: 10, textShadowOffset: { width: 0, height: 0 } };
}

/** Today's mountain photo is dimmed to 60% in the dark refresh (restrained, like the website's assessment photo). */
export const DARK_REFRESH_PHOTO_OPACITY = 0.6;

/**
 * Over Today's mountain photo: a fade into the page at the bottom (and a light veil at the top for the status bar),
 * plus, in Dark, a left-side fade so the greeting and the ivory date stay above 4.5 : 1 (TD1 review).
 */
export function todayHeroScrim(scheme: 'light' | 'dark', refresh = false, darkRefresh = false): string {
  const dark = darkRefresh ? DARK_PAGE_RGB : '23, 23, 23';
  const bg = scheme === 'dark' ? dark : refresh ? PAGE_RGB.refresh : PAGE_RGB.today;
  const down = `linear-gradient(180deg, rgba(${bg}, ${scheme === 'dark' ? 0.35 : 0.2}) 0%, rgba(${bg}, 0) 22%, rgba(${bg}, 0) 64%, rgba(${bg}, 0.7) 84%, rgb(${bg}) 98%)`;
  return scheme === 'dark' ? `${down}, linear-gradient(90deg, rgba(${dark}, 0.62) 0%, rgba(${dark}, 0.45) 45%, rgba(${dark}, 0) 75%)` : down;
}

/** The round header buttons over the photo: a soft veil instead of the sand fill. */
export const heroButtonFill = dynamicColor('rgba(255, 255, 255, 0.6)', 'rgba(255, 255, 255, 0.1)', REFRESH_EXTRA.elevated, XD.elevated);
/** The date under the greeting: secondary text on the light sky, ivory over the dark photo (TD1 review). */
export const heroDateText = dynamicColor(colors.light.text2, colors.dark.text, REFRESH_EXTRA.heroDate);

/** The rest day's drawn moon (no photo): its copper face and the faint rings around it. */
export function moonColors(scheme: 'light' | 'dark', refresh = false) {
  if (scheme === 'dark') {
    return { from: colors.dark.copperText, to: '#6B3B22', toOpacity: 1, ring1: 'rgba(212, 154, 115, 0.12)', ring2: 'rgba(212, 154, 115, 0.18)', opacity: 0.85 };
  }
  // The refresh: the same face in the bright orange family, rings in the burnt orange.
  return refresh
    ? { from: '#F0A26E', to: REFRESH_LIGHT.brand, toOpacity: 0.6, ring1: 'rgba(168, 73, 32, 0.10)', ring2: 'rgba(168, 73, 32, 0.14)', opacity: 0.7 }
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
export const dinoTag = smallPrimary;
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

/**
 * The coach's line on the reveal screen (dark in both themes): brand copper today; the light orange in the light-theme
 * refresh, where brand becomes the bright orange that is never text (7.0 : 1 on the dark screen).
 */
export const revealCoachText = dynamicColor(colors.light.brand, colors.dark.brand, REFRESH_EXTRA.orangeOnFeature);

/** The soft round glows behind the sticker: [colour, opacity, where it stops (0 to 1 of the radius)]. */
export const revealGlows = {
  glow: [['#B8734F', 0.55, 0], ['#7A4E36', 0.35, 0.42], ['#7A4E36', 0, 0.7]],
  halo: [['#5EEAD4', 0.42, 0], ['#9CBAD0', 0.3, 0.38], ['#9CBAD0', 0, 0.68]],
  goldGlow: [['#E0B25A', 0.55, 0], ['#A67A26', 0.28, 0.45], ['#A67A26', 0, 0.7]],
} as const satisfies Record<string, readonly (readonly [string, number, number])[]>;

/** The past-workout picker's small "Changed" tag tint: the warning tint, a step lighter in dark so it reads on the card. */
export const changedTint = dynamicColor(colors.light.warningBg, '#4A3A2C');

// ---- The sticker card (approved mockup, 2026-12-03) --------------------------------------------------------------

/**
 * The sticker card is a picture people save and share, so its colours are fixed in every theme (plain strings, not
 * theme colours: the old card took its copper from the theme and would have saved bright orange in the Light refresh).
 * All text is the one ink: 5.3 : 1 on the copper, 14.5 : 1 on the pill, 9.1 : 1 on the gold badge
 * (sticker-card-colors.test.ts).
 */
export const stickerCardColors = {
  card: '#C47A50',
  ink: '#171717',
  pill: '#F7E4CF',
  /** The white rim round the art, and the speech bubble. */
  rim: '#FFF6EC',
  gold: '#E0B25A',
  bubbleFold: '#E9CFB4',
  star: '#FFE7A8',
  line: 'rgba(23, 23, 23, 0.38)',
  edge: 'rgba(23, 23, 23, 0.10)',
  pillShadow: 'rgba(23, 23, 23, 0.18)',
  artShadow: '#3C1806',
  /** The shiny card's soft moving sheen (a warm light, drawn at 35 % at its brightest). */
  sheen: '#FFF0C8',
} as const;

/** The reveal's outlined "Save image" button on its always-dark screen: the Dark theme's strong line (3.9 : 1). */
export const revealGhostBorder = '#85796F';
