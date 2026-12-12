import { copper, edge, elevation, glow, iconBadge, radius, status, surface, type StatusTone, type ThemeName } from '@caltracker/design-tokens';
import type { TextStyle, ViewStyle } from 'react-native';
import { REFRESH_EXTRA_DARK, REFRESH_DARK } from '../../theme/dark-refresh';
import { REFRESH_EXTRA, REFRESH_LIGHT } from '../../theme/light-refresh';

// The shared look as plain styles (design-system-unification, PR 1). Pure functions of the scheme, so they are unit
// tested without a renderer. The kit always draws the one shared look (it does not wait for the refresh flags), so a
// migrated screen looks the same for every account. Nothing here is used by an existing screen yet.

export type KitScheme = ThemeName;
export type CardVariant = 'card' | 'feature' | 'inset';
/** `hairline` the standard warm edge, `copper` the hero edge, `selected` the 1.5 px copper edge + tint, `none` no edge. */
export type CardEdge = 'hairline' | 'copper' | 'selected' | 'none';

/** Theme colours of the shared look (the refreshed Light / Dark values), as plain strings. */
export const kitColors = (scheme: KitScheme) => (scheme === 'dark' ? REFRESH_DARK : REFRESH_LIGHT);

/** Text and marks on a charcoal feature card (words in the light copper, never the mark copper). */
export function onFeature(scheme: KitScheme) {
  const x = scheme === 'dark' ? REFRESH_EXTRA_DARK : REFRESH_EXTRA;
  return { text: x.onFeature, text2: x.onFeature2, copperText: x.orangeOnFeature };
}

const defaultEdge = (variant: CardVariant): CardEdge => (variant === 'feature' ? 'copper' : 'hairline');

/** A card's surface: fill, 1 px edge (or the 1.5 px selected edge), the soft shadow and the radius. */
export function cardStyle(scheme: KitScheme, variant: CardVariant = 'card', cardEdge?: CardEdge): ViewStyle {
  const e = cardEdge ?? defaultEdge(variant);
  const s = surface[scheme];
  // A selected feature card keeps its charcoal (the tint is for light cards; cream text would lose contrast on it).
  const fill = variant === 'feature' ? s.feature : e === 'selected' ? s.selected : variant === 'inset' ? s.inset : s.card;
  const border: ViewStyle = e === 'none' ? {} : { borderWidth: e === 'selected' ? edge.selectedWidth : edge.width, borderColor: edge[scheme][e] };
  const shadow: ViewStyle = variant === 'inset' ? {} : { boxShadow: elevation[scheme][variant] };
  return { backgroundColor: fill, borderRadius: variant === 'inset' ? radius.tile : radius.card, ...border, ...shadow };
}

/** The page's one soft copper glow: its colour and opacity (drawn top-right by GlowBackdrop). */
export const glowFor = (scheme: KitScheme) => glow[scheme];

/** The 40 px rounded-square badge (or the 20 px inline icon, no square) behind a copper line icon. */
export function badgeStyle(inline = false): ViewStyle {
  const size = inline ? iconBadge.inline : iconBadge.size;
  return inline
    ? { width: size, height: size, alignItems: 'center', justifyContent: 'center' }
    : { width: size, height: size, borderRadius: iconBadge.radius, backgroundColor: iconBadge.tint, alignItems: 'center', justifyContent: 'center' };
}
export const ICON_COPPER = copper;

/** A status pill's fill and label colour (muted, inside the palette). */
export const toneColors = (scheme: KitScheme, tone: StatusTone) => status[scheme][tone];

export type DeltaKind = 'up' | 'down' | 'same' | 'first';
/**
 * The delta pill's words and tone. `good` says whether the move is good for THIS metric (weight down can be good), so
 * colour follows good/bad, not up/down. Arrows are ▲/▼; "same" and "first" have none.
 */
export function deltaPill(kind: DeltaKind, label: string, good?: boolean): { tone: StatusTone; text: string; a11y: string } {
  if (kind === 'first') return { tone: 'first', text: label, a11y: label };
  if (kind === 'same') return { tone: 'same', text: label, a11y: label };
  const arrow = kind === 'up' ? '▲' : '▼';
  const isGood = good ?? kind === 'up';
  return { tone: isGood ? 'up' : 'down', text: `${arrow} ${label}`, a11y: `${kind === 'up' ? 'Up' : 'Down'} ${label}, ${isGood ? 'better' : 'worse'}` };
}

export const OVERLINE: TextStyle = { fontSize: 12, letterSpacing: 1.44, textTransform: 'uppercase' };
