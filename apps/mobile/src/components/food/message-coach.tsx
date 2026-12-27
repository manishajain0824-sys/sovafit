import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { palette, pressedOpacity } from '@/theme/theme';
import { font } from './food-type';

/** N3 mockup: one centred "Message coach" pill (chat icon) as the last element of the Food scroll, above the tab bar. */
/** `hidden`: a bottom bar (Added / Couldn't add) is showing over it. It keeps its space, so nothing jumps. */
export function MessageCoachButton({ onPress, hidden = false }: { onPress: () => void; hidden?: boolean }) {
  return (
    <View
      style={hidden ? [styles.wrap, { opacity: 0 }] : styles.wrap}
      pointerEvents={hidden ? 'none' : undefined}
      accessibilityElementsHidden={hidden || undefined}
      importantForAccessibility={hidden ? 'no-hide-descendants' : undefined}
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel="Message your coach"
        testID="food-message-coach"
        ph-label="food_message_coach"
        hitSlop={8}
        style={({ pressed }) => [styles.pill, pressed && { opacity: pressedOpacity }]}
      >
        <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke={palette.onPrimary} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
          <Path d="M4 5h16v11H9l-5 4z" />
        </Svg>
        <Text style={[font(700, 14), styles.label]}>Message coach</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: 6 },
  pill: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 18, borderRadius: 99, backgroundColor: palette.primary },
  label: { color: palette.onPrimary },
});
