import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { borderWidth } from '@caltracker/design-tokens';
import { palette, pressedOpacity, radius, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * One of the Coach screen's two big pill buttons (TH5): `primary` is the screen's one copper button (Message <coach>),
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
  const { text, bigLabel } = useTheme();
  const primary = tone === 'primary';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (badge ? `${label}, ${badge}` : label)}
      onPress={onPress}
      style={({ pressed }) => [styles.face, primary ? styles.primary : styles.secondary, pressed && styles.pressed]}
    >
      {icon}
      <Text style={[text('button'), styles.label, { color: primary ? palette.onPrimary : palette.text }, primary && bigLabel()]} numberOfLines={1}>
        {label}
      </Text>
      {badge ? (
        <View style={styles.pill}>
          <Text style={[text('caption'), styles.pillText]}>{badge}</Text>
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
    borderRadius: radius.pill,
  },
  primary: { backgroundColor: palette.primary },
  secondary: { borderWidth: borderWidth.secondaryButton, borderColor: palette.line },
  label: { fontSize: 17, flexShrink: 1 },
  pressed: { opacity: pressedOpacity },
  pill: { minWidth: 24, minHeight: 24, borderRadius: radius.pill, paddingHorizontal: space[2], justifyContent: 'center', alignItems: 'center', backgroundColor: palette.fill },
  pillText: { color: palette.text, fontSize: 13 },
});
