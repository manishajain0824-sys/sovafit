// Painter G1 (P8) logger, reveal and coach-form styles: pure functions from the kit tokens, so each is unit-tested
// (colours and contrast, Light and Dark) without a renderer. Colours come from @caltracker/design-tokens only.
import { cardLevels, colors, shadow, type ThemeName } from '@caltracker/design-tokens';
import type { TextStyle, ViewStyle } from 'react-native';
import { fontFamilyFor } from '@/theme/fonts';
import { ladderText } from './painter-style';

/** Spinners on these screens: the primary token (mockup `.spin`). */
export const painterSpinnerColor = (scheme: ThemeName): string => colors[scheme].primary;

/** The screen's one filled CTA (rule 27): primary fill, sh-md, at least 50 high; its label onPrimary. */
export function heroCtaStyle(scheme: ThemeName): { box: ViewStyle; label: TextStyle } {
  const c = colors[scheme];
  return {
    box: { minHeight: 50, backgroundColor: c.primary, boxShadow: shadow.md[scheme] },
    label: { color: c.onPrimary },
  };
}

/**
 * The sticker reveal's stage (mockup G1 r1-r3): the page background of the theme, words in text / text2, Continue the
 * filled primary CTA, Save image and Share the outlined ghost (card fill, 1.5 px primary edge, text label).
 */
export function revealStage(scheme: ThemeName): {
  screen: ViewStyle;
  lead: TextStyle;
  words: TextStyle;
  quiet: TextStyle;
  primary: ViewStyle;
  onPrimary: TextStyle;
  ghost: ViewStyle;
} {
  const c = colors[scheme];
  return {
    screen: { backgroundColor: c.bg },
    lead: { fontFamily: fontFamilyFor('sans', 800), fontSize: 17, lineHeight: 22, color: c.text, textAlign: 'center' },
    words: { color: c.text, textAlign: 'center' },
    quiet: { color: c.text2, textAlign: 'center' },
    primary: { backgroundColor: c.primary, boxShadow: shadow.md[scheme] },
    onPrimary: { color: c.onPrimary },
    ghost: { backgroundColor: c.card, borderWidth: 1.5, borderColor: c.primary, boxShadow: shadow.sm[scheme] },
  };
}

/** The form's segmented progress bar (mockup `.segbar`): track segments, primary fill. */
export function formBarColors(scheme: ThemeName): { track: ViewStyle; fill: ViewStyle } {
  const c = colors[scheme];
  return { track: { backgroundColor: c.track }, fill: { backgroundColor: c.primary } };
}

/** The form's header title (mockup `.ph h1` at 20): Playfair 700, text. */
export function formHeaderTitle(scheme: ThemeName): TextStyle {
  return { fontFamily: fontFamilyFor('serif', 700), fontSize: 20, lineHeight: 24, color: colors[scheme].text };
}

/** "Saved" / "Saving…" / "Offline, will sync" (mockup `.savedm`): 800, text2. */
export const formSavedText = (scheme: ThemeName): TextStyle => ({ fontFamily: fontFamilyFor('sans', 800), color: colors[scheme].text2, textAlign: 'right' });

/** A section's number (mockup `.nd`): nest fill, primary ring, text number. Done = primary circle, onPrimary tick (`.tick`). */
export function formNumberBadge(done: boolean, scheme: ThemeName): { box: ViewStyle; text: TextStyle; tick: string } {
  const c = colors[scheme];
  return {
    box: done
      ? { backgroundColor: c.primary, borderColor: c.primary, boxShadow: shadow.sm[scheme] }
      : { backgroundColor: cardLevels[scheme].nest, borderColor: c.primary, borderWidth: 1.5 },
    text: { color: c.text },
    tick: c.onPrimary,
  };
}

/** The coach's note and the "After you send" box (mockup `.note`): nest fill, nestBd hairline, text2 label over text. */
export function formNoteBox(scheme: ThemeName): { box: ViewStyle; who: TextStyle } {
  const lv = cardLevels[scheme];
  return {
    box: { backgroundColor: lv.nest, borderWidth: 1, borderColor: lv.nestBd },
    who: { color: colors[scheme].text2 },
  };
}

/** "Edit" on the review (mockup `.lnk`): the kit link, primary 800, no underline. */
export const formEditLink = (scheme: ThemeName): TextStyle => ({ ...ladderText('link', scheme), fontSize: 14, textDecorationLine: 'none' });

/** The round back button in the form's footer: card fill, edge hairline, sh-sm (like the kit icon button). */
export function formRoundBack(scheme: ThemeName): ViewStyle {
  return { backgroundColor: colors[scheme].card, borderWidth: 1, borderColor: cardLevels[scheme].edge, boxShadow: shadow.sm[scheme] };
}

/**
 * A pickable option inside a logger sheet (mockup `.feel span`, `.li`): off = nest fill, nest hairline, sh-sm, text;
 * on = the filled primary with its onPrimary label (feel) — `outline` keeps the nest fill and draws a 1.5 px primary
 * edge instead (the chosen substitute card, `.li.on`).
 */
export function sheetOptionStyle(on: boolean, scheme: ThemeName, outline: boolean = false): { box: ViewStyle; text: TextStyle } {
  const c = colors[scheme];
  const lv = cardLevels[scheme];
  const off: ViewStyle = { backgroundColor: lv.nest, borderWidth: 1, borderColor: lv.nestBd, boxShadow: shadow.sm[scheme] };
  if (!on) return { box: off, text: { color: c.text } };
  if (outline) return { box: { ...off, borderWidth: 1.5, borderColor: c.primary }, text: { color: c.text } };
  return { box: { ...off, backgroundColor: c.primary, borderColor: c.primary }, text: { color: c.onPrimary } };
}

/** A bottom sheet's surface (mockup `.sheet`): card fill with the edge hairline on top. */
export function bottomSheetStyle(scheme: ThemeName): ViewStyle {
  return { backgroundColor: colors[scheme].card, borderTopWidth: 1, borderLeftWidth: 1, borderRightWidth: 1, borderColor: cardLevels[scheme].edge };
}

/** A small status capsule in the logger (mockup `.sync`, the coach chip): fill, divider hairline, text2 label. */
export function statusChipStyle(scheme: ThemeName): { box: ViewStyle; text: TextStyle } {
  const c = colors[scheme];
  return { box: { backgroundColor: c.fill, borderWidth: 1, borderColor: c.divider }, text: { color: c.text2, fontFamily: fontFamilyFor('sans', 800) } };
}

/** The logger's tool pills (mockup `.pillt`): card fill, edge hairline, sh-sm; running (`.run`) = selected tint, 1.5 px primary edge. */
export function toolPillStyle(running: boolean, scheme: ThemeName): ViewStyle {
  const c = colors[scheme];
  return running
    ? { backgroundColor: c.selectedTint, borderWidth: 1.5, borderColor: c.primary, boxShadow: shadow.sm[scheme] }
    : { backgroundColor: c.card, borderWidth: 1, borderColor: cardLevels[scheme].edge, boxShadow: shadow.sm[scheme] };
}
