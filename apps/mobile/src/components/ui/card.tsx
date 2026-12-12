import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { elevatedFill, featureFill, palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * How a card sits on the page. Today all three are the card colour with no border and no shadow (UI rules §2.8). With
 * the light-theme refresh (useTheme().refresh) they lift: a 1 px border and a soft, low shadow; `elevated` is white
 * with a slightly deeper shadow (the screen's key card), `feature` is the screen's one charcoal hero card (put
 * onFeature / onFeature2 / orangeOnFeature on it).
 */
export type CardVariant = 'card' | 'elevated' | 'feature';

const FILL = { card: palette.card, elevated: elevatedFill, feature: featureFill } as const;

export function Card({
  children,
  style,
  testID,
  variant = 'card',
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  variant?: CardVariant;
}) {
  const { radius, space, device, lift } = useTheme();
  return (
    <View
      testID={testID}
      style={[styles.card, { backgroundColor: FILL[variant], borderRadius: radius.card, padding: device === 'tablet' ? space[6] : space[4], gap: space[4] }, lift(variant), style]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: palette.card },
});
