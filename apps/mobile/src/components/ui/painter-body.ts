// Painter helpers for the G3 detail screens (P10: Metrics, Customize, Injuries, Zoo). Pure functions from the design tokens, so they are unit-tested without a renderer.
import { cardLevels, colors, groupSpace, type ThemeName } from '@caltracker/design-tokens';
import type { TextStyle, ViewStyle } from 'react-native';
import { fontFamilyFor } from '@/theme/fonts';

/** A list card (variant l1 or hero) whose rows own their padding and dividers: side padding only, no gap between rows. */
export const listCardStyle: ViewStyle = { paddingHorizontal: groupSpace.cardPadding, paddingVertical: 0, gap: 0 };

/** The numbered pin on an injury row: a primary disc with on-primary text (rule 27: primary on badges and dots). minWidth, not width, so it grows with large text. */
export function pinBadgeStyle(scheme: ThemeName): { box: ViewStyle; text: TextStyle } {
  const c = colors[scheme];
  return {
    box: { minWidth: 28, minHeight: 28, borderRadius: 14, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
    text: { color: c.onPrimary, fontFamily: fontFamilyFor('sans', 800) },
  };
}

/** A Zoo journey dot (rule 27: progress fills use primary): reached = filled primary, ahead = track fill with the edge hairline. */
export function journeyDotStyle(reached: boolean, scheme: ThemeName, size: number): ViewStyle {
  const c = colors[scheme];
  return { width: size, height: size, borderRadius: size / 2, backgroundColor: reached ? c.primary : c.track, borderWidth: 1, borderColor: reached ? c.primary : cardLevels[scheme].edge };
}

/** The "Updating…" chip beside the Zoo title: a neutral capsule (text2 on track), 12/800. */
export function updatingChipStyle(scheme: ThemeName): { box: ViewStyle; text: TextStyle } {
  const c = colors[scheme];
  return {
    box: { alignSelf: 'flex-start', minHeight: 28, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 99, backgroundColor: c.track, justifyContent: 'center' },
    text: { color: c.text2, fontFamily: fontFamilyFor('sans', 800), fontSize: 12, lineHeight: 16 },
  };
}
