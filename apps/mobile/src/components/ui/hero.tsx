import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme/use-theme';

/** The hero card's corner (TH boards: a little rounder than other cards). */
export const HERO_RADIUS = 24;

/**
 * The one abstract copper gradient a screen may have (UI rules §2.10): a soft copper glow in the top-right corner over
 * a light diagonal wash. No photo. Colours are the theme's hero tokens, so it follows Light and Dark. With the
 * light- or dark-theme refresh it is a plain lifted card.
 */
export function Hero({ children, style, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { colors, space, restyled, lift } = useTheme();
  return (
    <View
      testID={testID}
      style={[
        {
          borderRadius: HERO_RADIUS,
          padding: space[4.5],
          gap: space[2.5],
          overflow: 'hidden',
          backgroundColor: colors.heroEnd,
          // Light/dark-theme refresh: the gradient becomes a plain lifted card (its hero tokens are the card colour there).
          ...(restyled ? null : { backgroundImage: `radial-gradient(circle at 100% 0%, ${colors.heroGlow} 0%, transparent 70%), linear-gradient(160deg, ${colors.heroStart}, ${colors.heroEnd})` }),
        },
        lift(),
        style,
      ]}
    >
      {children}
    </View>
  );
}
