import { breakpoints, colors, copper, edge, elevation, glow, radius, shadow, space, status, surface, type ColorToken } from '@caltracker/design-tokens';
import type { ColorValue } from 'react-native';
import { dynamicColor } from './dynamic-color';
import { MACRO_COLORS } from './macro-colors';
import { DARK_PAGE_RGB, REFRESH_DARK, REFRESH_EXTRA_DARK as XD } from './dark-refresh';
import { PAGE_RGB, REFRESH_EXTRA, REFRESH_LIGHT } from './light-refresh';

export type Device = 'phone' | 'tablet';

/**
 * Every colour token, light and dark in one value (dynamic-color.ios.ts): iOS draws the right one for the current
 * appearance, so StyleSheets made at load time switch too. Components that need a plain string (SVG, gradients)
 * use `useTheme().colors`, which re-renders on a theme change.
 */
export const palette = Object.fromEntries(
  (Object.keys(colors.light) as ColorToken[]).map((k) => [k, dynamicColor(colors.light[k], colors.dark[k])]),
) as Record<ColorToken, ColorValue>;

// ---- Light- and dark-theme refresh colours (light-refresh.ts, dark-refresh.ts) -----------------------------------
// Each is exactly today's colour while the refreshes are off; the light refresh changes only its light half, the dark
// refresh only its dark half.

/** Key cards (today's workout card, day tiles, the done card) and inputs: the card colour; white in the refresh. */
export const elevatedFill = dynamicColor(colors.light.card, colors.dark.card, REFRESH_EXTRA.elevated, XD.elevated);
/** Food tab, Today's plan: the Next up row's tint (Light: the mist-blue track colour; Dark: the copper selected tint, mockup v19). */
/** Look-check v21: the soft 1 pt edge of a no-photo meal tile, and of the Today's plan card in Dark. */
export const tileEdge = dynamicColor('#E5E6E4', '#3E3E3F');
export const planCardEdge = dynamicColor(colors.light.line, '#353637');
/** A shared workout's gallery: the dots of the pages you are not on, as drawn (the divider grey is lost on the dark card). */
export const galleryDotOff = dynamicColor('#C9CED3', '#4A4D50');
export const nextRowFill = dynamicColor(colors.light.track, colors.dark.selectedTint, undefined, REFRESH_DARK.selectedTint);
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
/** Macro colours on the Food tab (N3 mockup): protein copper, carbs green, fat gold, each readable on the card in its theme. */
export const macroColor = {
  protein: dynamicColor(MACRO_COLORS.light.protein, MACRO_COLORS.dark.protein),
  carbs: dynamicColor(MACRO_COLORS.light.carbs, MACRO_COLORS.dark.carbs),
  fat: dynamicColor(MACRO_COLORS.light.fat, MACRO_COLORS.dark.fat),
};
/** Progress tracks (streak bars, meters): the sand fill; a warmer track in the refresh. */
export const trackFill = dynamicColor(colors.light.fill, colors.dark.fill, REFRESH_EXTRA.track, XD.track);
/** Your week: the kcal / P / C / F switch track, the same as the Day | Week track on the Food tab (mockup v21 screen 5). */
export const weekSwitchTrack = dynamicColor(colors.light.track, colors.dark.track, colors.light.track, colors.dark.track);
/** Your week: the top card's 1 pt outline: the brand slate in Light (as Next up on the Food tab), copper in Dark. */
export const weekHeroEdge = dynamicColor(colors.light.brand, colors.dark.brand, colors.light.brand, XD.selectedEdge);
/** The soft 1 pt edge of a no-photo meal tile (mockup v21: Light #E5E6E4, Dark #3E3E3F). */
export const softTileEdge = dynamicColor('#E5E6E4', '#3E3E3F');
/** Primary buttons while pressed: today's primary (the press sinks the button); deep copper in the dark refresh. */
export const primaryPressed = dynamicColor(colors.light.primaryPressed, colors.dark.primaryPressed);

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
/**
 * A selected filter tile (round icon tile, mockup v54): Light = accent fill, ink outline, white icon; Dark = copper tint,
 * copper outline, ivory icon (the tile also glows, see recipe-filters.tsx).
 */
export const tileOnFill = dynamicColor(colors.light.primary, XD.selectedTint);
export const tileOnEdge = dynamicColor(colors.light.text, XD.selectedEdge);
export const tileOnIcon = dynamicColor(colors.light.onPrimary, REFRESH_DARK.text);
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
  /** The "Swapped from X · Undo" tag on the photo: a dark wash so the text reads on any photo. */
  tagFill: 'rgba(0,0,0,0.35)',
  /** The Swap pill's edge: the muted text today and in the light refresh; the field edge in the dark refresh (1 px). */
  swapEdge: dynamicColor('#B5ABA1', '#B5ABA1', undefined, REFRESH_DARK.line),
  /** The started card's progress bar: orange in every look (approved Swap drawing v8); the card is dark in both themes. */
  meter: dynamicColor(colors.dark.meter, colors.dark.meter),
} as const;

// ---- Workout photos (v2, owner 4 Dec 2026: sovafit-ops/feedback/2026-12-04-workout-photos-v2) ---------------------
// The photo fills the whole card (cover; workout-photos.ts places its subject), under a subtle see-through shade that
// is strongest behind the text on the left and nearly clear on the right. The photos are all dark, so a photo card is
// a dark card in BOTH themes (as Today's workout card always was): its words, chips and buttons use the fixed on-photo
// colours below, with a soft shadow under the words. Reduce Transparency and the accessibility text sizes get the plain
// card in the theme's own colours instead (card-photo.tsx, useCardPhoto).
// Contrast (reviews/2026-12-04-workout-photos-v2/model.py, all six photos, cards 110–380 pt tall): every text line
// passes at its 99th-percentile pixel and with the shadow; a few lone highlight pixels (metal glints) fall below at the
// strict worst pixel, listed in that folder's contrast.txt.

/** The fixed colours on a photo card (both themes). */
export const onPhoto = {
  /** The shade over the photo, and the card's own fill under it (while the photo loads). */
  shade: '#171513',
  text: '#F3E9DE',
  /** Overline, counts, sets line: one step brighter than the dark theme's muted text, for the photo behind. */
  text2: '#E0D6CB',
  /** "Done ✓ · 44 min". */
  done: '#8AD89E',
  /** Today's overline and "View log ›". */
  copper: '#EDBB96',
  /** Chips (muscles, Week · Day, Not on the plan, Swapped): a faint light fill and edge (design review, #209). */
  chipFill: 'rgba(243, 233, 222, 0.14)',
  chipEdge: 'rgba(243, 233, 222, 0.1)',
  /** The card's 1 px hairline. */
  cardEdge: 'rgba(243, 233, 222, 0.1)',
  /** Secondary buttons and pills (Preview, Swap, View summary): a see-through dark fill, a faint edge. Only Start
   * workout (and Resume, Continue) stays solid copper on a photo. */
  pillFill: 'rgba(23, 21, 19, 0.6)',
  pillEdge: 'rgba(243, 233, 222, 0.22)',
  /** The hairline above Today's "Up next" row on a photo. */
  divider: 'rgba(243, 233, 222, 0.16)',
} as const;

/** The shade's stops: [% of the card width, shade alpha]. */
export const PHOTO_SHADE: ReadonlyArray<readonly [number, number]> = [[0, 0.8], [50, 0.68], [80, 0.25], [100, 0.08]];

/**
 * The Light theme's photos are brighter than the Dark set's, so their shade is a little stronger (about 6% more at the
 * left): measured in sovafit-ops/checks/756/contrast.py, every Light photo then has at least 4.5:1 for both text colours at
 * the 99th-percentile pixel, cards 110-380 pt tall (the Dark shade left light-2 and light-3 at 3.9 and 4.0 for the small text).
 */
export const PHOTO_SHADE_LIGHT: ReadonlyArray<readonly [number, number]> = [[0, 0.86], [50, 0.76], [80, 0.3], [100, 0.1]];

/**
 * Today's done card only (MJ 24 Dec 2026): its words and links run across the whole photo, so the shade stays stronger to
 * the right. Contrast of every word on every photo: sovafit-ops/checks/b2-done-card/contrast.py.
 */
export const PHOTO_SHADE_WIDE: Record<'light' | 'dark', ReadonlyArray<readonly [number, number]>> = {
  dark: [[0, 0.8], [50, 0.72], [80, 0.65], [100, 0.63]],
  light: [[0, 0.86], [50, 0.8], [80, 0.75], [100, 0.74]],
};

/** The CSS gradient for PHOTO_SHADE (or PHOTO_SHADE_LIGHT for the Light theme's photos); `wide`: PHOTO_SHADE_WIDE. */
export function photoShade(scheme?: 'light' | 'dark', wide = false): string {
  const n = parseInt(onPhoto.shade.slice(1), 16);
  const rgb = `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  const stops = wide ? PHOTO_SHADE_WIDE[scheme ?? 'dark'] : scheme === 'light' ? PHOTO_SHADE_LIGHT : PHOTO_SHADE;
  return `linear-gradient(90deg, ${stops.map(([at, a]) => `rgba(${rgb}, ${a}) ${at}%`).join(', ')})`;
}

/** The soft shadow under every word on a photo card. */
export const photoTextShadow = {
  textShadowColor: 'rgba(0, 0, 0, 0.6)',
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 3,
} as const;

/**
 * How far across the card (0–1) words may run over a photo: titles to 64%, smaller text to 60%, so they stay over the
 * stronger half of the shade, clear of the photo's subject (workout-photos.ts, PHOTO_TARGET).
 */
export const PHOTO_TITLE_EDGE = 0.64;
export const PHOTO_TEXT_EDGE = 0.6;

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
/** The label photo's small "Check" tag: the same calm warning tag as "Changed". */
export const checkTint = changedTint;

// ---- The sticker card (approved mockup, 2026-12-03) --------------------------------------------------------------

/**
 * The sticker card is a picture people save and share, so its colours are fixed in every theme (plain strings, not
 * theme colours: the old card took its copper from the theme and would have saved bright orange in the Light refresh).
 * Light words on the slate; the cream bubble keeps its dark ink (contrast pairs in sticker-card-colors.test.ts).
 */
export const stickerCardColors = {
  /** Neutral dark slate (MJ, 22 Dec 2026), the same in Light and Dark. */
  card: '#343A40',
  /** Words on the card: the headline, the number in the pill and the logo. */
  text: '#F5F3EF',
  /** The info row's sentence. */
  textSoft: '#E0E0DC',
  /** Orange marks ("9.8 times", the bubble's sparks): the Dark primary (#E27D3D) is only 3.96 : 1 on the slate, so a step lighter (4.62 : 1). */
  accent: '#F08A47',
  /** Dark ink for the speech bubble's words and outline (the bubble stays cream) and the shiny stars' outline. */
  ink: '#171717',
  pill: '#59616A',
  /** The white rim round the art, and the speech bubble. */
  rim: '#FFF6EC',
  gold: '#E0B25A',
  bubbleFold: '#E9CFB4',
  star: '#FFE7A8',
  line: '#777E83',
  edge: 'rgba(255, 255, 255, 0.10)',
  pillShadow: 'rgba(0, 0, 0, 0.28)',
  artShadow: '#0B0D0F',
  /** The shiny card's soft moving sheen (a warm light, drawn at 35 % at its brightest). */
  sheen: '#FFF0C8',
} as const;

/** The reveal's outlined "Save image" button on its always-dark screen: the Dark theme's strong line (3.9 : 1). */
export const revealGhostBorder = '#85796F';

// ---- Workout summary: the progress recap (head coach #46, 9 Dec 2026: sovafit-ops/feedback/media/2026-12-09-progress-*) --
// Warm ivory page, two charcoal cards (Total Load, Overall Progress) and a light Exercise Progress card, each with a 1 px
// copper edge and a soft shadow; brand copper #B8734F for bars, the underline and the icons (marks only, never words);
// copper WORDS use a light copper on charcoal. Pale blue for progress, muted coral for a step back. The one gradient is
// the soft copper glow in the page's top-right corner. Plain strings (SVG, shadows), picked by scheme: Dark uses the
// dark refresh's charcoals (#201E1C cards, #292522 elevated) whatever its gate.

const RECAP_LIGHT = {
  copper,
  glow: glow.light.color,
  glowOpacity: glow.light.opacity,
  card: surface.light.card,
  cardEdge: edge.light.hairline,
  cardShadow: elevation.light.card,
  text: colors.light.text,
  text2: colors.light.text2,
  /** Last time's bar on the light card. */
  prevBar: '#DCE2E6',
  dark: surface.light.feature,
  darkEdge: edge.light.copper,
  darkShadow: elevation.light.feature,
  onDark: '#F0F0ED',
  onDark2: '#B9BEC2',
  /** "Total Load", the big %: light slate words on charcoal. */
  copperOnDark: '#9DB2C6',
  /** Last time's bar on the charcoal card. */
  prevBarOnDark: '#B9BEC2',
  divider: colors.light.divider,
  dividerOnDark: 'rgba(240, 240, 237, 0.16)',
  upBg: status.light.done.bg,
  upText: status.light.done.fg,
  downBg: status.light.same.bg,
  downText: status.light.same.fg,
  sameBg: status.light.same.bg,
  sameText: status.light.same.fg,
  firstBg: status.light.first.bg,
  firstText: status.light.first.fg,
};

export type RecapColors = { [K in keyof typeof RECAP_LIGHT]: K extends 'glowOpacity' ? number : string };

const RECAP_DARK: RecapColors = {
  copper,
  glow: glow.dark.color,
  glowOpacity: glow.dark.opacity,
  card: surface.dark.card,
  cardEdge: edge.dark.hairline,
  cardShadow: elevation.dark.card,
  text: colors.dark.text,
  text2: colors.dark.text2,
  prevBar: '#3A3D40',
  // One step above the Exercise card (#201E1C) with a stronger copper edge, so the two charcoal cards stand apart.
  dark: surface.dark.feature,
  darkEdge: edge.dark.copper,
  darkShadow: elevation.dark.feature,
  onDark: colors.dark.text,
  onDark2: colors.dark.text2,
  copperOnDark: '#E27D3D',
  prevBarOnDark: '#A79F97',
  divider: colors.dark.divider,
  dividerOnDark: 'rgba(219, 198, 180, 0.12)',
  upBg: status.dark.done.bg,
  upText: status.dark.done.fg,
  downBg: status.dark.same.bg,
  downText: status.dark.same.fg,
  sameBg: status.dark.same.bg,
  sameText: status.dark.same.fg,
  firstBg: status.dark.first.bg,
  firstText: status.dark.first.fg,
};

/** The summary's Done: the primary button (Dark copper, Light Deep Slate); the pressed fill is deeper and the label turns white. */
export const copperButton = { fill: palette.primary, pressed: primaryPressed, label: palette.onPrimary } as const;

/** The recap's colours for the theme on screen. */
export function recapColors(scheme: 'light' | 'dark'): RecapColors {
  return scheme === 'dark' ? RECAP_DARK : RECAP_LIGHT;
}

/** The barcode scanner's viewfinder: dark in both themes because it shows the camera, with a white frame and label. */
export const viewfinder = { fill: '#000000', ink: '#FFFFFF', scrim: 'rgba(0,0,0,0.55)', readingScrim: 'rgba(0,0,0,0.8)' } as const;

/** The meal icon tile (Food tab meal cards, the Add-to card): the kit's slate tint in Light, the dark fill in Dark (the icon on it is the accent: slate in Light, orange in Dark). One token for every meal icon. */
export const mealIconTile = dynamicColor(colors.light.track, colors.dark.fill);

/** Your week's By meal bar (mockup v20): four strengths of the one accent (Light slate, Dark copper), darkest first; the share text on each (white where the fill is dark, ink where it is light). */
export const mealShareFill = [dynamicColor('#4A6075', '#E07B39'), dynamicColor('#8795A4', '#A85E2A'), dynamicColor('#AEB8C2', '#8A5028'), dynamicColor('#D5DAE0', '#5E3B22')] as const;
export const mealShareText = [dynamicColor('#FFFFFF', '#14110F'), dynamicColor('#14110F', '#FFFFFF'), dynamicColor('#14110F', '#FFFFFF'), dynamicColor('#14110F', '#FFFFFF')] as const;
/** Look-check v21 (My meal plan): the soft edge of a no-photo tile, the card edge (8% ink) and the soft card shadow. */
export const mealTileEdge = dynamicColor('#E5E6E4', '#3E3E3F');
export const mealCardEdge = dynamicColor('rgba(26, 29, 33, 0.08)', 'rgba(255, 255, 255, 0.08)');
export const mealCardShadow = '0px 1px 3px rgba(0, 0, 0, 0.08)';

/** A row lifted off the page by the finger (the Swap page's days): the large shadow, and one right under the row. */
export const liftedShadow = {
  light: `${shadow.lg.light}, 0px 10px 24px rgba(0, 0, 0, 0.28)`,
  dark: `${shadow.lg.dark}, 0px 10px 24px rgba(0, 0, 0, 0.28)`,
} as const;
