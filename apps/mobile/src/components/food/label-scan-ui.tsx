import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { ThemeName } from '@caltracker/design-tokens';
import { TextButton } from '@/components/ui';
import { painterCardStyle } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { pressedOpacity } from '@/theme/theme';
import { font, foodText } from './food-type';

// Create a food, "Scan the label" (mockup create-food Main / Scanned, MJ 19 Dec): the button before a scan, and the
// "Filled from the label" banner after one. Reading happens on the phone; nothing is saved until Save.

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;
const line = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** "Scan the label to fill this in": a full-width card button with a label-scan mark. */
export function ScanLabelButton({ onPress, busy, scheme }: { onPress: () => void; busy: boolean; scheme: ThemeName }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}
      accessibilityHint="Takes or chooses a photo of the nutrition panel and fills in what it can read. Nothing is saved until you tap Save."
      testID="custom-scan"
      style={({ pressed }) => [painterCardStyle('l1', scheme), styles.button, pressed && { opacity: pressedOpacity }]}
    >
      <Svg width={22} height={22} viewBox="0 0 20 20" {...line} stroke={colors.accentText} strokeWidth={1.8} {...hidden}>
        <Path d="M2 6V3.5A1.5 1.5 0 013.5 2H6M14 2h2.5A1.5 1.5 0 0118 3.5V6M18 14v2.5a1.5 1.5 0 01-1.5 1.5H14M6 18H3.5A1.5 1.5 0 012 16.5V14M6 7h8M6 10h8M6 13h5" />
      </Svg>
      <Text style={[font(700, 16), styles.flex]}>{busy ? 'Reading the label…' : 'Scan the label to fill this in'}</Text>
    </Pressable>
  );
}

/** After a scan: "Filled from the label", check against the pack, then Save; "Scan again" starts over. */
export function ScanBanner({ onScanAgain, busy, scheme }: { onScanAgain: () => void; busy: boolean; scheme: ThemeName }) {
  const { colors } = useTheme();
  return (
    <View style={[painterCardStyle('l1', scheme), styles.banner]} testID="custom-scan-banner" accessibilityLiveRegion="polite">
      <Svg width={22} height={22} viewBox="0 0 22 22" {...line} stroke={colors.accentText} strokeWidth={1.8} {...hidden}>
        <Circle cx={11} cy={11} r={9} />
        <Path d="M7 11.5l2.5 2.5L15 8.5" />
      </Svg>
      <View style={styles.flex}>
        <Text style={font(800, 16)}>Filled from the label</Text>
        <Text style={[font(500, 13), foodText.muted]}>Check the numbers against the pack, then Save.</Text>
      </View>
      <TextButton title={busy ? 'Reading…' : 'Scan again'} onPress={() => (busy ? undefined : onScanAgain())} testID="custom-scan-again" />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  button: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
