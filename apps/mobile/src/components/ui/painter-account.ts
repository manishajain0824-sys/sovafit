// Painter G5 (P15) account list styles: pure functions from the kit styles, so each is unit-tested without a renderer.
import { colors, type ThemeName } from '@caltracker/design-tokens';
import type { TextStyle, ViewStyle } from 'react-native';
import { ladderText, painterCardStyle, sectionLabelSpacing } from './painter-style';

/** Rows in an account list are 56 pt high (audit G5 section 0); they grow with large text, never clip. */
export const ACCOUNT_ROW_MIN = 56;

/** The card a list of rows sits in: the L1 card with no inner padding or gap (rows carry their own dividers). */
export function accountListCard(scheme: ThemeName): ViewStyle {
  return { ...painterCardStyle('l1', scheme), padding: 0, gap: 0 };
}

/** A group title: the section label (rule 26), text2 caps with the label spacing. Wraps instead of truncating. */
export function accountGroupTitle(scheme: ThemeName): TextStyle {
  return { ...ladderText('sectionLabel', scheme), ...sectionLabelSpacing };
}

/** The tick for a chosen row: the primary token (audit G5 section 0). */
export const accountTickColor = (scheme: ThemeName): string => colors[scheme].primary;

/** Skeleton rows standing in for a list while it loads (plan section 6): count, height, and the card they sit in. */
export const ACCOUNT_SKELETON = { rows: 3, height: 20 } as const;
