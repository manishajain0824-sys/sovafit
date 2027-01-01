// Painter G5 (P15) account list styles: pure functions from the kit styles, so each is unit-tested without a renderer.
import { cardLevels, colors, groupSpace, shadow, typeLadder, type ThemeName } from '@caltracker/design-tokens';
import { fontFamilyFor } from '@/theme/fonts';
import type { TextStyle, ViewStyle } from 'react-native';
import { cardOverlay, ladderText, painterCardStyle, sectionLabelSpacing } from './painter-style';

/** Rows in an account list are 56 pt high (audit G5 section 0); they grow with large text, never clip. */
export const ACCOUNT_ROW_MIN = 56;

/** The card a list of rows sits in: the L1 card (or the hero with its glow), no inner padding or gap (rows carry their own dividers). */
export function accountListCard(scheme: ThemeName, hero = false): ViewStyle {
  return { ...painterCardStyle(hero ? 'hero' : 'l1', scheme), ...(hero ? cardOverlay('hero', scheme) : null), padding: 0, gap: 0 };
}

/**
 * A Settings group title: the section label (rule 26) one ladder step up (the secondary size), text2 caps, with an
 * extra row gap below it. Settings only; the shared sectionLabel role and spacing stay as they are. Wraps, never truncates.
 */
export function accountGroupTitle(scheme: ThemeName): TextStyle {
  const base = ladderText('sectionLabel', scheme);
  const { size, lineHeight } = typeLadder.secondary;
  return {
    ...base,
    fontSize: size,
    lineHeight,
    letterSpacing: (typeLadder.sectionLabel.trackingEm ?? 0) * size,
    ...sectionLabelSpacing,
    marginBottom: sectionLabelSpacing.marginBottom + groupSpace.insideRows,
  };
}

/** The tick for a chosen row: the primary token (audit G5 section 0). */
export const accountTickColor = (scheme: ThemeName): string => colors[scheme].primary;

/** Skeleton rows standing in for a list while it loads (plan section 6): count, height, and the card they sit in. */
export const ACCOUNT_SKELETON = { rows: 3, height: 20 } as const;

// ---- Delete account (P16, audit G5 section 4, mockup frames c1-c8) -------------------------------------------------

/**
 * "Delete my account" (frames c1/c2): off = the error tint with an error hairline and error label; on (DELETE typed, or
 * deleting) = filled error with the onError label. Dark onError is Obsidian (#17191B on #E07A6A, 6.4 : 1; white was 2.9 : 1),
 * Light is white on #A8432F. Same tokens as the trash buttons, so one contrast pair covers both.
 */
export function deleteButtonStyle(on: boolean, scheme: ThemeName): { box: ViewStyle; label: TextStyle; spinner: string } {
  const c = colors[scheme];
  return {
    box: {
      minHeight: 52,
      borderRadius: 16,
      borderWidth: 1.5,
      borderColor: c.error,
      backgroundColor: on ? c.error : c.errorBg,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
      boxShadow: (on ? shadow.md : shadow.sm)[scheme],
    },
    label: { fontFamily: fontFamilyFor('sans', 800), fontSize: 17, lineHeight: 22, textAlign: 'center', color: on ? c.onError : c.error },
    spinner: on ? c.onError : c.error,
  };
}

/** The coach warning inside the "what is erased" hero: a nested box (nest fill, nestBd hairline), 14/20 800. */
export function deleteCalloutStyle(scheme: ThemeName): { box: ViewStyle; text: TextStyle } {
  const lv = cardLevels[scheme];
  return {
    box: { backgroundColor: lv.nest, borderWidth: 1, borderColor: lv.nestBd, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, boxShadow: shadow.sm[scheme] },
    text: { fontFamily: fontFamilyFor('sans', 800), fontSize: 14, lineHeight: 20, color: colors[scheme].text },
  };
}

/** The "Type DELETE" field: 52 high, radius 14, nest fill; its border turns primary while focused (frame c2). */
export function deleteFieldStyle(focused: boolean, scheme: ThemeName): TextStyle {
  const lv = cardLevels[scheme];
  return { minHeight: 52, borderRadius: 14, borderWidth: 1, borderColor: focused ? colors[scheme].primary : lv.nestBd, backgroundColor: lv.nest, paddingHorizontal: 14, color: colors[scheme].text };
}

/**
 * The "Are you sure?" dialog (frame c8): a centred card on the scrim, title 15.5/800, body 13/700 text2 (600 is not bundled), two equal buttons
 * under a divider. No = copperText 800 (the safe answer, read first); Yes = the error colour. Each button is >= 48 high.
 */
export function deleteDialogStyle(scheme: ThemeName, large = false) {
  const c = colors[scheme];
  const lv = cardLevels[scheme];
  // At large text the two answers stand under each other: half the box is too narrow for "account".
  const btn: ViewStyle = { ...(large ? {} : { flex: 1 }), minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8 };
  const btnText: TextStyle = { fontFamily: fontFamilyFor('sans', 800), fontSize: 15, lineHeight: 20, textAlign: 'center' };
  return {
    scrim: { flex: 1, justifyContent: 'center', paddingHorizontal: 40, backgroundColor: c.scrim } as ViewStyle,
    card: { backgroundColor: c.card, borderWidth: 1, borderColor: lv.edge, borderRadius: 18, overflow: 'hidden', boxShadow: shadow.lg[scheme] } as ViewStyle,
    body: { paddingHorizontal: 14, paddingTop: 16, paddingBottom: 14, gap: 4 } as ViewStyle,
    title: { fontFamily: fontFamilyFor('sans', 800), fontSize: 16, lineHeight: 21, textAlign: 'center', color: c.text } as TextStyle,
    message: { fontFamily: fontFamilyFor('sans', 700), fontSize: 13, lineHeight: 18, textAlign: 'center', color: c.text2 } as TextStyle,
    buttons: { flexDirection: large ? 'column' : 'row', borderTopWidth: 1, borderTopColor: c.divider } as ViewStyle,
    no: btn,
    yes: { ...btn, ...(large ? { borderTopWidth: 1, borderTopColor: c.divider } : { borderLeftWidth: 1, borderLeftColor: c.divider }) } as ViewStyle,
    noText: { ...btnText, color: c.copperText } as TextStyle,
    yesText: { ...btnText, color: c.error } as TextStyle,
  };
}

/** "Your account has been deleted" (frame e1): a 72 pt primary circle, shadow md, with the onPrimary tick (>= 3 : 1 icon). */
export function deletedTickStyle(scheme: ThemeName): { circle: ViewStyle; mark: string } {
  const c = colors[scheme];
  return {
    circle: { width: 72, height: 72, borderRadius: 36, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', boxShadow: shadow.md[scheme] },
    mark: c.onPrimary,
  };
}
