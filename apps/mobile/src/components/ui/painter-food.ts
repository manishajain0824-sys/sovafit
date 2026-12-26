// Painter G11 Food styles (P25): pure functions from the design tokens, unit-tested without a renderer.
import { cardLevels, colors, groupSpace, pill, shadow, type ThemeName } from '@caltracker/design-tokens';
import type { TextStyle, ViewStyle } from 'react-native';
import { MACRO_COLORS } from '../../theme/macro-colors';
import { heroGlowImage, painterCardStyle } from './painter-style';

/**
 * The Food calorie card's colours (owner, 17 Dec 2026): Light = a white hero card (rule 27: border, glow, sh-lg) with the
 * Light macro names, bar track and primary ring on it; Dark keeps the elevated charcoal card, so it returns null there and the
 * card uses its existing tokens.
 */
export function kcalCardLight(scheme: ThemeName) {
  if (scheme !== 'light') return null;
  const c = colors.light;
  return { fill: c.card, on: c.text, on2: c.text2, track: c.track, ring: c.primary, macro: MACRO_COLORS.light } as const;
}

/** The hero card style for the calorie card in Light (white fill, hero border and glow); null in Dark. */
export function kcalCardHeroStyle(scheme: ThemeName): ViewStyle | null {
  if (scheme !== 'light') return null;
  return { ...painterCardStyle('hero', 'light'), backgroundImage: heroGlowImage('light') };
}

/** Training / Rest chips (owner, 17 Dec 2026, rule 16): primary, not green. Fill = the selected tint, edge = primary, label = text. */
export function dayKindChipColors(scheme: ThemeName) {
  const c = colors[scheme];
  return { fill: c.selectedTint, edge: c.primary, mark: c.primary, label: c.text } as const;
}

/** Chip on the food screens (rule 21): selected = filled primary + onPrimary label; otherwise the card fill with the edge hairline and sh-sm. 44 high (the touch size). */
export function foodChipStyle(selected: boolean, scheme: ThemeName): { box: ViewStyle; text: TextStyle } {
  const c = colors[scheme];
  return {
    box: {
      minHeight: 44,
      paddingHorizontal: 16,
      borderRadius: pill.radius,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: selected ? c.primary : c.card,
      borderWidth: 1,
      borderColor: selected ? c.primary : cardLevels[scheme].edge,
      boxShadow: shadow.sm[scheme],
    },
    text: { color: selected ? c.onPrimary : c.text },
  };
}

/** A grouped list card (rules 14, 26): L1 card, no padding, rows inside separated by a hairline. */
export function groupListStyle(scheme: ThemeName): { card: ViewStyle; separator: ViewStyle } {
  return {
    card: { ...painterCardStyle('l1', scheme), padding: 0, gap: 0 },
    separator: { height: 1, marginLeft: groupSpace.cardPadding, backgroundColor: cardLevels[scheme].nestBd },
  };
}

/**
 * Search steps (drawing 2026-12-24-search-steps): a nested card inside the list card, under the foods already found.
 * A finished step has a success tick and text2 words; the one still running has the primary ring and the text colour.
 */
export function searchStepsStyle(scheme: ThemeName): { box: ViewStyle; done: string; now: string; doneText: string; nowText: string } {
  const c = colors[scheme];
  return {
    box: {
      ...painterCardStyle('nested', scheme, groupListStyle(scheme).card.borderRadius as number),
      boxShadow: undefined,
      gap: 6,
      padding: undefined,
      paddingVertical: 12,
      paddingHorizontal: 14,
      marginHorizontal: groupSpace.cardPadding,
      marginTop: 4,
      marginBottom: 12,
    },
    done: c.success,
    now: c.primary,
    doneText: c.text2,
    nowText: c.text,
  };
}

/** The inverted undo bar (rule 27 inverse): text-colour fill, page-colour label, lg shadow. */
export function undoBarStyle(scheme: ThemeName): { bar: ViewStyle; text: TextStyle; button: ViewStyle; buttonText: TextStyle } {
  const c = colors[scheme];
  return {
    bar: { backgroundColor: c.text, boxShadow: shadow.lg[scheme] },
    text: { color: c.bg },
    button: { backgroundColor: c.bg },
    buttonText: { color: c.text },
  };
}

/** Hero card for a screen's key number (detail kcal card, daily calories): hero border, glow overlay in the style. */
export function foodHeroStyle(scheme: ThemeName): ViewStyle {
  return { ...painterCardStyle('hero', scheme), backgroundImage: heroGlowImage(scheme) };
}
