import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { bigButtonStyle } from '@/components/ui/painter-coach';
import { pressedOpacity, radius, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * One of the Coach screen's two big pill buttons (TH5): `primary` is the screen's one filled button (Message <coach>),
 * `secondary` an outline (Recipes from <coach>). An icon, a label and an optional count pill ("1 new"). Fades a little
 * when pressed.
 */
export function BigButton({ label, icon, tone, badge, onPress, testID, accessibilityLabel }: {
  label: string;
  icon: ReactNode;
  tone: 'primary' | 'secondary';
  badge?: string | null;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const { text, bigLabel, scheme } = useTheme();
  const s = bigButtonStyle(tone, scheme);
  const primary = tone === 'primary';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (badge ? `${label}, ${badge}` : label)}
      onPress={onPress}
      style={({ pressed }) => [styles.face, s.face, pressed && styles.pressed]}
    >
      {icon}
      <Text style={[text('button'), styles.label, s.label, primary && bigLabel()]} numberOfLines={2}>
        {label}
      </Text>
      {badge ? (
        <View style={[styles.pill, s.pill]}>
          <Text style={[text('caption'), styles.pillText, s.pillText]}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  face: {
    alignSelf: 'stretch',
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2.5],
    paddingHorizontal: space[4],
    paddingVertical: space[2],
    borderRadius: radius.pill,
  },
  label: { fontSize: 17, flexShrink: 1, textAlign: 'center' },
  pressed: { opacity: pressedOpacity },
  pill: { minWidth: 24, minHeight: 24, borderRadius: radius.pill, paddingHorizontal: space[2], justifyContent: 'center', alignItems: 'center' },
  pillText: { fontSize: 13 },
});
