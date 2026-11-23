import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** A card: the card colour on the page, no border and no shadow (UI rules §2.8). */
export function Card({ children, style, testID }: { children: ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { radius, space, device } = useTheme();
  return (
    <View testID={testID} style={[styles.card, { borderRadius: radius.card, padding: device === 'tablet' ? space[6] : space[4], gap: space[4] }, style]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: palette.card },
});
