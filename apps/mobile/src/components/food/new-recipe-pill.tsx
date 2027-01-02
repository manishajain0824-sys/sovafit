import { Pressable, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { isLargeText } from '@/lib/large-text';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { PlusIcon } from './icons';

/** Under this width, or at the largest text, the pill says "New" so the title beside it is never cut. */
const NARROW = 380;
const LABEL_MAX_SCALE = 1.4;

/** "+ New recipe" at the top of Recipes, on every tab (Luis, 1 Jan 2027, drawing-v2). */
export function NewRecipePill({ onPress }: { onPress: () => void }) {
  const { fontScale, width } = useWindowDimensions();
  const { lift } = useTheme();
  const short = isLargeText(fontScale) || width < NARROW;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="New recipe"
      testID="recipes-new-top"
      style={({ pressed }) => [lift('outline'), styles.pill, pressed && styles.pressed]}
    >
      <PlusIcon size={16} color={palette.onPrimary} />
      <Text style={[font(700, 14), styles.label]} maxFontSizeMultiplier={LABEL_MAX_SCALE} numberOfLines={1}>
        {short ? 'New' : 'New recipe'}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: tapTarget.min, paddingHorizontal: 14, borderRadius: 999, backgroundColor: palette.primary },
  pressed: { opacity: pressedOpacity },
  label: { color: palette.onPrimary },
});
