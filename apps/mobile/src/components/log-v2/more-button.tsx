// Logger v2: the "•••" beside an exercise's name (Swap exercise / + Add exercise), a full tap target.
import { Pressable, StyleSheet, Text } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

export function MoreButton({ testID, label, onPress }: { testID: string; label: string; onPress: () => void }) {
  const { logText: text } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} style={({ pressed }) => [styles.more, pressed && { opacity: pressedOpacity }]}>
      <Text maxFontSizeMultiplier={logMaxFontScale(1.3)} style={[text('sectionHeading'), styles.dots]}>
        •••
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  more: { width: tapTarget.min, minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  dots: { color: palette.text2, fontSize: 14, letterSpacing: 1, fontFamily: fontFamilyFor('sans', 800) },
});
