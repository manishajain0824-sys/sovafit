// Painter sheet styles (P15b/P27, audit G3): MenuSheet and the sheets built on it. Pure functions from the design tokens,
// unit-tested without a renderer. Colours come from @caltracker/design-tokens only (theme/no-raw-colours.test.ts).
import { cardLevels, colors, shadow, type ThemeName } from '@caltracker/design-tokens';
import type { TextStyle, ViewStyle } from 'react-native';
import { ladderText } from './painter-style';

/** Sheet corner radius (audit G3: 26 px, a grab bar and a hairline top edge). */
export const SHEET_RADIUS = 26;
/** Menu rows stay at least this tall (Patterns board: full-width rows >= 52 pt; the hit area is well over 44). */
export const SHEET_ROW_MIN = 52;

/** The sheet itself: the page colour with the card edge hairline along the top so it reads on the dimmed page in Dark. */
export function sheetSurface(scheme: ThemeName): ViewStyle {
  return { backgroundColor: colors[scheme].bg, borderTopWidth: 1, borderColor: cardLevels[scheme].edge, borderTopLeftRadius: SHEET_RADIUS, borderTopRightRadius: SHEET_RADIUS };
}

/** The little handle at the top of a bottom sheet (decorative). */
export function grabBar(scheme: ThemeName): ViewStyle {
  return { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, marginTop: 8, backgroundColor: colors[scheme].line };
}

/** A group of rows (and the Cancel row): the L1 card, edge hairline, sh-sm. */
export function sheetGroup(scheme: ThemeName, radius: number): ViewStyle {
  return { backgroundColor: colors[scheme].card, borderWidth: 1, borderColor: cardLevels[scheme].edge, borderRadius: radius, overflow: 'hidden', boxShadow: shadow.sm[scheme] };
}

/** Row label: card title (15/800); a destructive row is the error token. */
export function sheetLabel(scheme: ThemeName, destructive: boolean): TextStyle {
  return { ...ladderText('cardTitle', scheme), color: destructive ? colors[scheme].error : colors[scheme].text };
}

/** Heading: card title in full-strength text. */
export function sheetHeading(scheme: ThemeName): TextStyle {
  return { ...ladderText('cardTitle', scheme), color: colors[scheme].text };
}

/** Subtitle and detail lines: 13/600 in full-strength text (the grey text2 is only 4.0 : 1 on the Light sheet). Never below 12. */
export function sheetNote(scheme: ThemeName): TextStyle {
  return { ...ladderText('secondary', scheme), color: colors[scheme].text };
}

/** Hairline between rows. */
export const sheetDivider = (scheme: ThemeName): string => colors[scheme].divider;

/** Icon colour for a row: the label's colour, so a red row has a red icon. */
export const sheetIconColor = (scheme: ThemeName, destructive: boolean): string => (destructive ? colors[scheme].error : colors[scheme].text);
