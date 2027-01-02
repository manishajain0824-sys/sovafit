// Painter kit styles (P1, rules 21, 26, 27): pure functions from the design tokens, so each variant is unit-tested without a renderer.
// Colours come from @caltracker/design-tokens only (no raw hex or rgba here: theme/no-raw-colours.test.ts).
import { hexAlpha, accentLong, chartTheme, type ChartMetric, accentSmall, iconTileOnGradient, cardLevels, colors, groupSpace, heroGlowShape, iconBadge, iconButtonSize, nestedRadiusInset, pill, pillSize, radius, shadow, tileWash, typeLadder, type LadderRole, type PillVariant, type ThemeName } from '@caltracker/design-tokens';
import type { ColorValue, TextStyle, ViewStyle } from 'react-native';
import { fontFamilyFor } from '@/theme/fonts';
import { serifLineHeight } from '../../theme/serif-line';

export type PainterCardVariant = 'l1' | 'hero' | 'row' | 'tile' | 'nested';

const TILE_RADIUS = 18;

/**
 * The hero's corner glow (rule 27): a radial gradient from the top-left, drawn by an overlay with pointerEvents none.
 * The corner is written "0px 0px": React Native reads a position only with px or %, and drops the whole glow for a bare 0.
 */
export function heroGlowImage(scheme: ThemeName): string {
  return `radial-gradient(${heroGlowShape.width}px ${heroGlowShape.height}px at 0px 0px, ${cardLevels[scheme].heroGlow}, transparent ${Math.round(heroGlowShape.stop * 100)}%)`;
}

/** The small card's upward wash (rule 26): primary 10%, gone by 55%. */
export function tileWashImage(scheme: ThemeName): string {
  const w = tileWash[scheme];
  return `linear-gradient(0deg, ${w.from}, ${w.to} ${Math.round(w.end * 100)}%)`;
}

/** A first-time workout summary's big total card: the accent at 18% from the top-left corner, gone by 70%. */
export function bigTotalImage(scheme: ThemeName): string {
  return `linear-gradient(160deg, ${hexAlpha(colors[scheme].primary, 0.18)}, transparent 70%)`;
}

/** A list card with room to breathe (the recipe list, 30 Dec 2026): the accent from the top-left corner, gone by 55%. */
export function softCornerImage(scheme: ThemeName): string {
  const a = accentSmall[scheme];
  return `linear-gradient(160deg, ${a.gradientFrom}, ${a.gradientTo} 55%)`;
}

/** Which cards draw an overlay: hero = glow, tile = wash. */
export function cardOverlay(variant: PainterCardVariant, scheme: ThemeName): { backgroundImage: string } | null {
  if (variant === 'hero') return { backgroundImage: heroGlowImage(scheme) };
  if (variant === 'tile') return { backgroundImage: tileWashImage(scheme) };
  return null;
}

/** Radius of each variant's card (the accent line hugs it). */
export const cardRadius = (variant: PainterCardVariant, parentRadius: number = radius.card): number =>
  variant === 'tile' ? TILE_RADIUS : variant === 'nested' ? parentRadius - nestedRadiusInset : radius.card;

/** Length of the stretch of curve the accent line keeps at each end; the rest of the edge is clipped (rules 4, 20). */
const ACCENT_REACH = 16;

/**
 * Accent line (rules 4, 15, 20, 21): wide cards (row, or l1 with `accent`) get a curved LEFT-edge line, small tiles a curved
 * BOTTOM-edge line (`tileBottomLine`), both the primary token. The line is one border of a rounded box, so it follows the card radius and tapers
 * to nothing at the corners; `clip` cuts the box to the first 16 px so it never runs along the straight edge into content.
 * Returns null for cards without a line. Drawn by overlays with pointerEvents none.
 */
export function accentLine(variant: PainterCardVariant, scheme: ThemeName, accent: boolean = false): { clip: ViewStyle; line: ViewStyle } | null {
  const a = accentSmall[scheme];
  if (variant === 'row' || (variant === 'l1' && accent)) return leftEdgeLine(cardRadius(variant) - 1, a.lineWidth, a.line); // inside the 1 px card border
  return null;
}

/** The curved LEFT line for any rounded card: `r` = the card's inner radius, `width` the line, `color` its colour. Kit cards and food/progress cards share it. */
export function leftEdgeLine(r: number, width: number, color: ColorValue): { clip: ViewStyle; line: ViewStyle } {
  return {
    clip: { position: 'absolute', top: 0, bottom: 0, left: 0, width: ACCENT_REACH, overflow: 'hidden' },
    line: { position: 'absolute', top: 0, bottom: 0, left: 0, width: r * 2, borderRadius: r, borderLeftWidth: width, borderColor: color },
  };
}

/**
 * The tile's curved BOTTOM line (rule 4): a strip along the straight bottom plus a quarter-crescent in each bottom corner, so the
 * line follows the card's corner arc and tapers to nothing up the side, exactly as the left line does at the top and bottom of a row.
 * `corner` boxes are r x r SVGs (outer arc = the card's inner corner, inner edge a curve `width` higher in the middle).
 */
export function tileBottomLine(scheme: ThemeName): { r: number; width: number; color: string; left: ViewStyle; right: ViewStyle; strip: ViewStyle; leftPath: string; rightPath: string } {
  const r = cardRadius('tile') - 1;
  const { lineWidth: width, line: color } = accentSmall[scheme].tile;
  const box: ViewStyle = { position: 'absolute', bottom: 0, width: r, height: r };
  return {
    r,
    width,
    color,
    left: { ...box, left: 0 },
    right: { ...box, right: 0 },
    strip: { position: 'absolute', left: r, right: r, bottom: 0, height: width, backgroundColor: color },
    leftPath: `M0 0 A${r} ${r} 0 0 0 ${r} ${r} L${r} ${r - width} Q0 ${r - width} 0 0 Z`,
    rightPath: `M${r} 0 A${r} ${r} 0 0 1 0 ${r} L0 ${r - width} Q${r} ${r - width} ${r} 0 Z`,
  };
}

/** L1 = card fill, `edge` hairline, shadow.md. hero = accent border, shadow.lg. row = a list row (L1 look, sm shadow, 12 padding). tile = small card (md, 12). nested = nest fill, nestBd hairline, sm, radius = parent minus 6. */
export function painterCardStyle(variant: PainterCardVariant, scheme: ThemeName, parentRadius: number = radius.card): ViewStyle {
  const c = colors[scheme];
  const lv = cardLevels[scheme];
  const base: ViewStyle = { backgroundColor: c.card, borderWidth: 1, borderColor: lv.edge, borderRadius: radius.card, padding: groupSpace.cardPadding, gap: groupSpace.insideRows, overflow: 'hidden', boxShadow: shadow.md[scheme] };
  switch (variant) {
    case 'hero':
      return { ...base, borderColor: lv.heroBorder, boxShadow: shadow.lg[scheme] };
    case 'row':
      return { ...base, padding: groupSpace.cardPaddingSmall, flexDirection: 'row', alignItems: 'center', boxShadow: shadow.sm[scheme] };
    case 'tile':
      return { ...base, borderRadius: TILE_RADIUS, padding: groupSpace.cardPaddingSmall };
    case 'nested':
      return { ...base, backgroundColor: lv.nest, borderColor: lv.nestBd, borderRadius: parentRadius - nestedRadiusInset, padding: groupSpace.cardPaddingSmall, boxShadow: shadow.sm[scheme] };
    default:
      return base;
  }
}

/** A type-ladder role as a React Native text style. Bricolage 600 is not bundled: 700 stands in. */
export function ladderText(role: LadderRole, scheme: ThemeName): TextStyle {
  const t = typeLadder[role];
  const weight = t.weight === 600 ? 700 : t.weight;
  const colour = role === 'secondary' || role === 'meta' || role === 'sectionLabel' ? colors[scheme].text2 : role === 'link' ? colors[scheme].primary : colors[scheme].text;
  return {
    fontFamily: fontFamilyFor(t.family, weight),
    fontSize: t.size,
    lineHeight: role === 'pageTitle' ? serifLineHeight(t.size, t.lineHeight) : t.lineHeight,
    color: colour,
    ...(t.trackingEm ? { letterSpacing: t.trackingEm * t.size } : null),
    ...(t.uppercase ? { textTransform: 'uppercase' as const } : null),
  };
}

/** Section label (rule 26): 12/800 caps, tracking .08em, text2, no rule line; 28 above (after the previous section), 8 below. */
export const sectionLabelSpacing = { marginTop: groupSpace.betweenSections - groupSpace.betweenCards, marginBottom: groupSpace.labelToCard - groupSpace.betweenCards, marginHorizontal: 4 } as const;

/** Pill (rule 21): 34 visual, 13/800, padding 6 x 14, sh-sm only. Dark action = 1.5 px primary hairline + wash + palette text; Light action = solid slate + white. */
export function pillStyle(variant: PillVariant, scheme: ThemeName): { box: ViewStyle; text: TextStyle; hitSlop: number } {
  const v: { bg: string; fg: string; border: string | null; borderWidth?: number } = pill[scheme][variant];
  return {
    box: {
      minHeight: pillSize.visual,
      paddingVertical: pillSize.paddingY,
      paddingHorizontal: pillSize.paddingX,
      borderRadius: pill.radius,
      backgroundColor: v.bg,
      borderWidth: v.border ? (v.borderWidth ?? 1) : 0,
      borderColor: v.border ?? 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 6,
      boxShadow: variant === 'saved' ? undefined : shadow.sm[scheme],
    },
    text: { color: v.fg, fontFamily: fontFamilyFor('sans', 800), fontSize: pillSize.fontSize, lineHeight: 18 },
    hitSlop: (pillSize.hit - pillSize.visual) / 2,
  };
}

/** Chip: the same capsule as a neutral pill with a divider hairline; selected = selectedTint + selectedEdge. */
export function chipStyle(selected: boolean, scheme: ThemeName): { box: ViewStyle; text: TextStyle; hitSlop: number } {
  const c = colors[scheme];
  return {
    box: {
      minHeight: 28,
      paddingVertical: 3,
      paddingHorizontal: 10,
      borderRadius: pill.radius,
      backgroundColor: selected ? c.selectedTint : c.fill,
      borderWidth: selected ? 1.5 : 1,
      borderColor: selected ? c.selectedEdge : c.divider,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      boxShadow: shadow.sm[scheme],
    },
    text: { color: c.text, fontFamily: fontFamilyFor('sans', 800), fontSize: 12, lineHeight: 16 },
    hitSlop: (iconButtonSize.hit - 28) / 2,
  };
}

/** Icon tile: the shared 40 px badge with the 12 px radius. Its inside is the darker on-gradient fill (every tile sits on an accent or gradient card), so the glyph keeps >= 3 : 1. */
export function iconTileStyle(scheme: ThemeName): ViewStyle {
  return { width: iconBadge.size, height: iconBadge.size, borderRadius: iconBadge.radius, backgroundColor: iconTileOnGradient[scheme].fill, alignItems: 'center', justifyContent: 'center' };
}

/** Icon button: 36 visual round, card fill, edge hairline, sh-sm; hitSlop brings it to 44. */
export function iconButtonStyle(scheme: ThemeName): { box: ViewStyle; hitSlop: number } {
  return {
    box: { width: iconButtonSize.visual, height: iconButtonSize.visual, borderRadius: iconButtonSize.visual / 2, backgroundColor: colors[scheme].card, borderWidth: 1, borderColor: cardLevels[scheme].edge, alignItems: 'center', justifyContent: 'center', boxShadow: shadow.sm[scheme] },
    hitSlop: (iconButtonSize.hit - iconButtonSize.visual) / 2,
  };
}

/**
 * Segment (rule 27: the selected segment may use primary): a track with equal 44 px options; the selected one is a primary fill.
 * `hug`: each option is as wide as its words plus 11 px a side (the Recipe Editor drawing's Nutrition switch), for a track
 * that sits beside a heading and is not stretched. Equal options have no width of their own, so there they collapsed.
 * A hugged option is never narrower than the 44 px touch width ("g" alone would be about 34).
 */
export function segmentStyle(selected: boolean, scheme: ThemeName, hug: boolean = false): { box: ViewStyle; text: TextStyle } {
  const c = colors[scheme];
  return {
    box: { ...(hug ? { flexGrow: 0, flexShrink: 1, flexBasis: 'auto', paddingHorizontal: 11, minWidth: iconButtonSize.hit } : { flex: 1 }), minHeight: iconButtonSize.hit - 8, borderRadius: pill.radius, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? c.primary : 'transparent' },
    text: { color: selected ? c.onPrimary : c.text2, fontFamily: fontFamilyFor('sans', 800), fontSize: 13, lineHeight: 18 },
  };
}
export const segmentTrackStyle = (scheme: ThemeName): ViewStyle => ({ flexDirection: 'row', padding: 4, borderRadius: pill.radius, backgroundColor: colors[scheme].track, borderWidth: 1, borderColor: cardLevels[scheme].edge });

/** Skeleton: the loading fill, no shadow, no border. */
export const skeletonStyle = (scheme: ThemeName, width: ViewStyle['width'], height: number, round: number = 8): ViewStyle => ({ width, height, borderRadius: round, backgroundColor: colors[scheme].loading });

/** Add pill (rule 28, `.btn-add`): 44 high, radius 99, filled primary, 13/800, a 16 px plus first, padding 0 x 18, sh-sm. One style for every "Add ..." action. */
export function addPillStyle(scheme: ThemeName): { box: ViewStyle; text: TextStyle; hitSlop: number } {
  const c = colors[scheme];
  return {
    box: { minHeight: 44, borderRadius: pill.radius, paddingHorizontal: 18, gap: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: c.primary, boxShadow: shadow.sm[scheme] },
    text: { fontFamily: fontFamilyFor('sans', 800), fontSize: 13, lineHeight: 18, color: c.onPrimary },
    hitSlop: 0,
  };
}

/** Section hairline (rule 29): a whole-pixel 2 px box (1 px of text2 at 30%, 1 px at 6%), after the label, reaching the card edge. */
export function sectionRuleStyle(scheme: ThemeName): { box: ViewStyle; strong: ViewStyle; soft: ViewStyle } {
  const t2 = colors[scheme].text2;
  return {
    // Ends on the card's right edge (the same gutter as the cards), never past it (MJ, 19 Dec).
    box: { flex: 1, height: 2, marginLeft: 8, marginRight: 0 },
    strong: { height: 1, backgroundColor: hexAlpha(t2, 0.3) },
    soft: { height: 1, backgroundColor: hexAlpha(t2, 0.06) },
  };
}

/** The soft accent wash of an `l1` card with the accent line: from the line's side, fading out over the card. */
export function accentWashImage(scheme: ThemeName): string {
  const a = accentSmall[scheme];
  return `linear-gradient(90deg, ${a.gradientFrom} 0%, ${a.gradientTo} ${Math.round(a.gradientEnd * 100)}%)`;
}

/** The long accent card's right-to-left gradient (the Food week card): a stronger surface at the right edge fading out, over the accent wash on the left. */
export function longCardImage(scheme: ThemeName): string {
  const a = accentLong[scheme];
  return `linear-gradient(270deg, ${a.edgeFrom} 0%, ${a.edgeTo} ${Math.round(a.edgeEnd * 100)}%), linear-gradient(90deg, ${a.washFrom} 0%, ${a.washTo} ${Math.round(a.washEnd * 100)}%)`;
}

/** The week card's icon tile fill (solid, darker than the card). */
export function onGradientTileFill(scheme: ThemeName): string {
  return iconTileOnGradient[scheme].fill;
}

/**
 * Chart look (P9, rule 5; audit G3 section 9) resolved from `chartTheme` for one theme: primary line + 18% to 0 area, divider
 * gridlines, 11 px text2 axis text, bars (chosen solid, the rest 42%), the value bubble and the empty (dashed track) look.
 * One function so Strength, Metrics and the empty state read from the same tokens in Light and Dark.
 */
export function chartStyle(scheme: ThemeName, metric: ChartMetric = 'weight') {
  const c = colors[scheme];
  const line = chartTheme.metric[scheme][metric];
  return {
    line,
    lineWidth: chartTheme.lineWidth,
    areaTop: hexAlpha(line, 0.18),
    areaBottom: hexAlpha(line, 0),
    grid: c[chartTheme.grid.color],
    gridWidth: chartTheme.grid.width,
    axisSize: chartTheme.axis.fontSize,
    axisText: c[chartTheme.axis.color],
    guide: c.text2,
    barChosen: line,
    barRest: hexAlpha(line, 0.42),
    barRadius: chartTheme.barRadius,
    dotRing: c.card,
    bubbleFill: c.text,
    bubbleText: c.bg,
    emptyTrack: c[chartTheme.empty.track],
    emptyText: c[chartTheme.empty.text],
  } as const;
}

/** The dashed empty chart (a range with no sessions): a dashed outline on the track colour, no data, no copy. */
export function chartEmptyStyle(scheme: ThemeName): ViewStyle {
  const s = chartStyle(scheme);
  return { height: 120, borderRadius: radius.input, borderWidth: 1.5, borderStyle: 'dashed', borderColor: s.emptyTrack, backgroundColor: 'transparent' };
}

export type WeekState = 'all' | 'some' | 'none' | 'rest';
/** Weekly bar fill (Consistency): all planned done = solid primary, some = primary 42%, none or rest = the track. Status, not time, so the legend stays. */
export function weekBarFill(state: WeekState, scheme: ThemeName): string {
  const s = chartStyle(scheme, 'consistency');
  const primary = colors[scheme].primary;
  return state === 'all' ? primary : state === 'some' ? hexAlpha(primary, 0.42) : s.emptyTrack;
}

/** Calendar day (Consistency): a worked-out day is a primary fill with onPrimary text; today carries a 2 px primary ring. */
export function calendarDayStyle(trained: boolean, isToday: boolean, scheme: ThemeName): { box: ViewStyle; textColor: string } {
  const c = colors[scheme];
  return {
    box: { backgroundColor: trained ? c.primary : 'transparent', ...(isToday ? { borderWidth: 2, borderColor: c.primary } : null) },
    textColor: trained ? c.onPrimary : c.text,
  };
}

/** An upcoming day's number (Consistency): the caption grey. In Light, Graphite (text2) read as the same ink as a past day. */
export function upcomingDayColor(scheme: ThemeName): string {
  return colors[scheme].text3;
}

/**
 * The Food tab's Recipes card (#622 "copper-filled"): in Dark the card is filled with copper (primary) and everything on it
 * is Obsidian (onPrimary, 6.1 : 1), without the hero glow. Light's primary is slate, so Light keeps the white hero card
 * (null: the caller's hero style and colours stay).
 */
export function recipesCardFill(scheme: ThemeName): { card: ViewStyle; ink: string; tile: string } | null {
  if (scheme !== 'dark') return null;
  const c = colors.dark;
  return { card: { backgroundColor: c.primary, borderColor: c.primary, backgroundImage: 'none' }, ink: c.onPrimary, tile: hexAlpha(c.onPrimary, 0.14) };
}

/**
 * The Food week's dashed status pill ("Not logged", "Under 1,472"). Sized by its words (no fixed basis) and never shrunk:
 * a fixed basis let "Under 1,472" run out of the pill into the numbers, and shrinking broke words mid-word at large text
 * ("No/t lo/gg/ed"). The row wraps instead, so the numbers drop to the next line when the pill doesn't fit.
 */
export const weekStatusPillLayout = { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', maxWidth: '100%' } as const satisfies ViewStyle;
