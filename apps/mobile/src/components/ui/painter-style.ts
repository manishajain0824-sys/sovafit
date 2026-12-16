// Painter kit styles (P1, rules 21, 26, 27): pure functions from the design tokens, so each variant is unit-tested without a renderer.
// Colours come from @caltracker/design-tokens only (no raw hex or rgba here: theme/no-raw-colours.test.ts).
import { cardLevels, colors, groupSpace, heroGlowShape, iconBadge, iconBadgeTint, iconButtonSize, nestedRadiusInset, pill, pillSize, radius, shadow, tileWash, typeLadder, type LadderRole, type PillVariant, type ThemeName } from '@caltracker/design-tokens';
import type { TextStyle, ViewStyle } from 'react-native';
import { fontFamilyFor } from '@/theme/fonts';

export type PainterCardVariant = 'l1' | 'hero' | 'row' | 'tile' | 'nested';

const TILE_RADIUS = 18;

/** The hero's corner glow (rule 27): a radial gradient from the top-left, drawn by an overlay with pointerEvents none. */
export function heroGlowImage(scheme: ThemeName): string {
  return `radial-gradient(${heroGlowShape.width}px ${heroGlowShape.height}px at 0 0, ${cardLevels[scheme].heroGlow}, transparent ${Math.round(heroGlowShape.stop * 100)}%)`;
}

/** The small card's upward wash (rule 26): primary 10%, gone by 55%. */
export function tileWashImage(scheme: ThemeName): string {
  const w = tileWash[scheme];
  return `linear-gradient(0deg, ${w.from}, ${w.to} ${Math.round(w.end * 100)}%)`;
}

/** Which cards draw an overlay: hero = glow, tile = wash. */
export function cardOverlay(variant: PainterCardVariant, scheme: ThemeName): { backgroundImage: string } | null {
  if (variant === 'hero') return { backgroundImage: heroGlowImage(scheme) };
  if (variant === 'tile') return { backgroundImage: tileWashImage(scheme) };
  return null;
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
    lineHeight: t.lineHeight,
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

/** Icon tile: the shared 40 px badge with the 12 px radius and the theme's primary tint. */
export function iconTileStyle(scheme: ThemeName): ViewStyle {
  return { width: iconBadge.size, height: iconBadge.size, borderRadius: iconBadge.radius, backgroundColor: iconBadgeTint[scheme], alignItems: 'center', justifyContent: 'center' };
}

/** Icon button: 36 visual round, card fill, edge hairline, sh-sm; hitSlop brings it to 44. */
export function iconButtonStyle(scheme: ThemeName): { box: ViewStyle; hitSlop: number } {
  return {
    box: { width: iconButtonSize.visual, height: iconButtonSize.visual, borderRadius: iconButtonSize.visual / 2, backgroundColor: colors[scheme].card, borderWidth: 1, borderColor: cardLevels[scheme].edge, alignItems: 'center', justifyContent: 'center', boxShadow: shadow.sm[scheme] },
    hitSlop: (iconButtonSize.hit - iconButtonSize.visual) / 2,
  };
}

/** Segment (rule 27: the selected segment may use primary): a track with equal 44 px options; the selected one is a primary fill. */
export function segmentStyle(selected: boolean, scheme: ThemeName): { box: ViewStyle; text: TextStyle } {
  const c = colors[scheme];
  return {
    box: { flex: 1, minHeight: iconButtonSize.hit - 8, borderRadius: pill.radius, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? c.primary : 'transparent' },
    text: { color: selected ? c.onPrimary : c.text2, fontFamily: fontFamilyFor('sans', 800), fontSize: 13, lineHeight: 18 },
  };
}
export const segmentTrackStyle = (scheme: ThemeName): ViewStyle => ({ flexDirection: 'row', padding: 4, borderRadius: pill.radius, backgroundColor: colors[scheme].track, borderWidth: 1, borderColor: cardLevels[scheme].edge });

/** Skeleton: the loading fill, no shadow, no border. */
export const skeletonStyle = (scheme: ThemeName, width: ViewStyle['width'], height: number, round: number = 8): ViewStyle => ({ width, height, borderRadius: round, backgroundColor: colors[scheme].loading });
