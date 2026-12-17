// Painter community styles (P11): pure functions on top of painter-style.ts, unit-tested without a renderer.
import { cardLevels, colors, shadow, type ThemeName } from '@caltracker/design-tokens';
import type { ViewStyle } from 'react-native';
import { painterCardStyle } from './painter-style';

/** A feed post (L1 card). The pinned post gets the hero edge and a selected tint so it reads as highlighted. Padding and gap are set by the post. */
export function postCardStyle(pinned: boolean, scheme: ThemeName): ViewStyle {
  const base = painterCardStyle('l1', scheme);
  if (!pinned) return base;
  return { ...base, backgroundColor: colors[scheme].selectedTint, borderColor: cardLevels[scheme].heroBorder };
}

/** The share box at the top of the feed: an L1 card used as a row (no extra padding of its own). */
export function shareBoxStyle(scheme: ThemeName): ViewStyle {
  return { ...painterCardStyle('l1', scheme), flexDirection: 'row', alignItems: 'center' };
}

/** A small box inside a card or sheet (profile stats, hint, request chip): the nested fill and hairline. */
export function nestedBoxStyle(scheme: ThemeName): ViewStyle {
  return painterCardStyle('nested', scheme);
}

/** An inbox row: a list row card; unread = selected tint and the hero edge. Text may wrap, so the row grows (minHeight only). */
export function inboxRowStyle(unread: boolean, scheme: ThemeName): ViewStyle {
  const c = colors[scheme];
  return {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    borderRadius: painterCardStyle('row', scheme).borderRadius,
    borderWidth: 1,
    backgroundColor: unread ? c.selectedTint : c.card,
    borderColor: unread ? cardLevels[scheme].heroBorder : cardLevels[scheme].edge,
    boxShadow: shadow.sm[scheme],
  };
}

/** The reaction tray that floats over the feed: card fill, edge hairline and the large shadow (the border width stays the tray's own, for its layout maths). */
export function floatingTrayStyle(scheme: ThemeName): ViewStyle {
  return { backgroundColor: colors[scheme].card, borderColor: cardLevels[scheme].edge, boxShadow: shadow.lg[scheme] };
}

/** A flat card (L1) holding switch rows or list rows; the caller sets its horizontal padding. */
export function listCardStyle(scheme: ThemeName): ViewStyle {
  return { ...painterCardStyle('l1', scheme), padding: 0, gap: 0 };
}
