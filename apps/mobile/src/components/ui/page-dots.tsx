import { StyleSheet, View } from 'react-native';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** The row of dots under a swipeable gallery; the dot of the page on screen is filled. Not read by screen readers: the gallery says its own place. */
export function PageDots({ count, page, testID }: { count: number; page: number; testID?: string }) {
  const { space } = useTheme();
  return (
    <View style={[styles.dots, { gap: space[2] }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={testID}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.dot, { backgroundColor: i === page ? palette.brand : palette.divider }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
