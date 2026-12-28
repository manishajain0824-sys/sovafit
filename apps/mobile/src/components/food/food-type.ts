// Text styles for the food screens, sized as in the approved mockups (food canvas, 2026-11-09).
import { StyleSheet, type TextStyle } from 'react-native';
import { fontFamilyFor } from '@/theme/fonts';
import { italicFont } from '@/theme/italic';
import { palette } from '@/theme/theme';

/** Bricolage at a weight and size, in ink. (The mockups' 600 uses the bundled 500 file.) */
export function font(weight: 500 | 700 | 800, size: number): TextStyle {
  return { fontFamily: fontFamilyFor('sans', weight), fontSize: size, color: palette.text };
}

/** A bold or italic part of a recipe's instructions. */
export function runFont(run: { bold: boolean; italic: boolean }, size: number): TextStyle {
  const weight = run.bold ? 800 : 500;
  return run.italic ? { ...font(weight, size), ...italicFont(weight) } : font(weight, size);
}

export const foodText = StyleSheet.create({
  // Screen titles in the serif (TH4).
  title: { fontFamily: fontFamilyFor('serif', 700), fontSize: 30, lineHeight: 33, color: palette.text, letterSpacing: -0.3 },
  // Section label (rule 26/29): 12/800 caps, tracking .08em, text2.
  overline: { ...font(800, 12), lineHeight: 16, textTransform: 'uppercase', letterSpacing: 0.96, color: palette.text2 },
  heading: font(800, 18),
  muted: { color: palette.text2 },
});

