// Logger v2: the icon-only Swap beside an exercise's "•••" (coach feedback 8 Dec: "for easier access"). The same
// action as the menu's "Swap exercise". Narrower than the ••• so the name keeps its room; the hit slop makes up a full
// tap target.
import { Pressable, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { tapTarget } from '@caltracker/design-tokens';
import { palette, pressedOpacity } from '@/theme/theme';

export function SwapButton({
  testID,
  onPress,
  stacked = false,
}: {
  testID: string;
  onPress: () => void;
  /** Under the ••• in a superset's narrow card (the name keeps its width): as wide as the •••, a little shorter. */
  stacked?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Swap exercise"
      hitSlop={stacked ? { top: 0, bottom: 4, left: 0, right: 0 } : { top: 4, bottom: 4, left: 4, right: 0 }}
      style={({ pressed }) => [stacked ? styles.stacked : styles.swap, pressed && { opacity: pressedOpacity }]}
    >
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={palette.text2} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
        <Path d="M7 4 3 8l4 4" />
        <Path d="M3 8h13a4 4 0 0 1 4 4" />
        <Path d="m17 20 4-4-4-4" />
        <Path d="M21 16H8a4 4 0 0 1-4-4" />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  swap: { width: 36, minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  stacked: { width: tapTarget.min, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
});
