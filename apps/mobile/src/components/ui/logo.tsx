import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { typeScale } from '@caltracker/design-tokens';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';

const SIZE = { md: 19, lg: 34 } as const;

/** The Sovafit mark (an "S" from two stacked arcs finishing with a dot, on a copper tile: the 2026-11-23 theme) drawn
 *  from the theme's tokens, next to the lowercase wordmark. Read as one image named Sovafit. */
export function LogoMark({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Rect width={120} height={120} rx={27} fill={palette.brand} />
      <Path d="M81.8 35.8 A24 17 0 1 0 60 60 A24 17 0 1 1 53.8 93.4" fill="none" stroke={palette.onBrand} strokeWidth={16} strokeLinecap="round" />
      <Circle cx={38} cy={76} r={9} fill={palette.brandDot} />
    </Svg>
  );
}

export function Logo({ size = 'md' }: { size?: keyof typeof SIZE }) {
  const fontSize = SIZE[size];
  const markSize = Math.round(fontSize * 1.45);
  const font = {
    fontFamily: fontFamilyFor('sans', 800),
    fontSize,
    letterSpacing: size === 'lg' ? Math.round((typeScale.screenTitle.trackingEm ?? 0) * fontSize * 100) / 100 : 0,
  };
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Sovafit" style={[styles.row, { gap: fontSize * 0.36 }]}>
      <LogoMark size={markSize} />
      <Text style={[styles.text, font]} maxFontSizeMultiplier={1.4}>
        sovafit
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start' },
  text: { color: palette.ink },
});
