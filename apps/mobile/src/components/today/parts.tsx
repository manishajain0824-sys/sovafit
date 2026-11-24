import { StyleSheet, Text, useWindowDimensions, type ColorValue } from 'react-native';
import { typeScale } from '@caltracker/design-tokens';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';

/** Above this text size, cards that sit side by side stack instead, so large Dynamic Type never squeezes them. */
const STACK_AT_FONT_SCALE = 1.3;

/** True when the client uses a large text size: side-by-side tiles stack. */
export function useStacked(): boolean {
  return useWindowDimensions().fontScale >= STACK_AT_FONT_SCALE;
}

/** Small bold capitals over a card ("TODAY'S WORKOUT"), in the secondary text colour (TH2) or the one given (TD: copper). */
export function Overline({ children, color }: { children: string; color?: ColorValue }) {
  return (
    <Text style={[styles.overline, color !== undefined && { color }]} accessibilityRole="header">
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  overline: {
    fontFamily: fontFamilyFor('sans', typeScale.screenTitle.weight),
    fontSize: typeScale.caption.size.phone,
    letterSpacing: typeScale.caption.size.phone * 0.09,
    textTransform: 'uppercase',
    color: palette.text2,
  },
});
