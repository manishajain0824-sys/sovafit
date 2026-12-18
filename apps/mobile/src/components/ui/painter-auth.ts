// Painter G6 (P17) signed-out screens: sign in, forgot password, link confirmed, invite. Pure functions from the kit styles,
// so each is unit-tested (contrast included) without a renderer. Style only: nothing here knows about sign-in or sessions.
import { cardLevels, colors, heroGlowShape, mixHex, type ThemeName } from '@caltracker/design-tokens';
import type { TextStyle, ViewStyle } from 'react-native';
import { ladderText, painterCardStyle } from './painter-style';

/** The form card is the screen's one hero (rule 27; mockup G6 `.card`): accent border, corner glow, shadow.lg; 20 x 18 padding, 14 between rows. */
export function authCardStyle(scheme: ThemeName): ViewStyle {
  return { ...painterCardStyle('hero', scheme), paddingVertical: 20, paddingHorizontal: 18, gap: 14 };
}

/** A card with an error as its first row (the confirmed screen's failure): the L1 card, no glow, same padding and gap. */
export function authPlainCardStyle(scheme: ThemeName): ViewStyle {
  return { ...painterCardStyle('l1', scheme), paddingVertical: 20, paddingHorizontal: 18, gap: 14 };
}

/** Title: the page-title rung (serif 30/33, text). No numberOfLines anywhere: large text wraps. */
export const authTitleStyle = (scheme: ThemeName): TextStyle => ladderText('pageTitle', scheme);

/** The short note under the title ("Let's train!"): the secondary rung (13/600 text2), mockup `.hn`. */
export const authNoteStyle = (scheme: ThemeName): TextStyle => ladderText('secondary', scheme);

/** Title and note sit 6 apart (mockup: the 14 card gap less the note's 8 tuck). */
export const AUTH_TITLE_GAP = 6;

/** Lead and notice lines inside the card ("Enter your email...", the reset-sent status, invite messages): secondary 13/600 text2. */
export const authLeadStyle = (scheme: ThemeName): TextStyle => ladderText('secondary', scheme);

/** A lead that names what the client acts on (the invite email line): the same size in the main text colour. */
export function authLeadStrongStyle(scheme: ThemeName): TextStyle {
  return { ...ladderText('secondary', scheme), color: colors[scheme].text };
}

/** The "New here?" line: a centred lead. */
export function authCentredLeadStyle(scheme: ThemeName): TextStyle {
  return { ...ladderText('secondary', scheme), textAlign: 'center' };
}

/** Spinners (loading invite, confirming the link): the primary token (mockup `.spin`). */
export const authSpinnerColor = (scheme: ThemeName): string => colors[scheme].primary;

/** Error text colour on the card. ErrorText draws `palette.error`, which is this token in each theme. */
export const authErrorColor = (scheme: ThemeName): string => colors[scheme].error;

/**
 * The brightest point of the hero card: the card fill under the full corner glow (the glow is the primary token at an alpha).
 * Contrast tests hold text to 4.5 : 1 on this as well as on the plain card, so text near the top-left never drops below.
 */
export function authGlowPeak(scheme: ThemeName): string {
  return authGlowAt(scheme, 0, 0);
}

/**
 * The hero card's fill at (x, y) from its top-left: the card under the corner glow, which fades linearly from the glow alpha
 * at the corner to nothing at `stop` of the 240 x 100 ellipse (heroGlowImage).
 */
export function authGlowAt(scheme: ThemeName, x: number, y: number): string {
  const m = /,\s*([\d.]+)\s*\)$/.exec(cardLevels[scheme].heroGlow);
  const peak = m ? Number(m[1]) : 0;
  const d = Math.hypot(x / heroGlowShape.width, y / heroGlowShape.height);
  const alpha = peak * Math.max(0, 1 - d / heroGlowShape.stop);
  return mixHex(colors[scheme].card, colors[scheme].primary, alpha);
}

/**
 * The highest an error can sit in the AuthShell card: below the card's top padding, the title (one 33 pt line, taken at the
 * smallest iOS text size, 0.8x) and the 14 gap; 18 in from the left edge. An error is never the first row of the hero card
 * (the confirmed screen's failure card, where it is, uses the L1 card with no glow).
 */
export const AUTH_FIRST_ERROR_AT = { x: 18, y: 20 + Math.floor(33 * 0.8) + 14 } as const;
