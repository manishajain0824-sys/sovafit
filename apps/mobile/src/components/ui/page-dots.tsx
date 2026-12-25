import { StyleSheet, View, type ColorValue } from 'react-native';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * The row of dots under a swipeable gallery; the dot of the page on screen is filled. Not read by screen readers: the
 * gallery says its own place. `offColor`: the unfilled dots, where the default is too faint on what lies behind.
 */
export function PageDots({ count, page, offColor = palette.divider, testID }: { count: number; page: number; offColor?: ColorValue; testID?: string }) {
  const { space } = useTheme();
  return (
    <View style={[styles.dots, { gap: space[2] }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={testID}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.dot, { backgroundColor: i === page ? palette.brand : offColor }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
