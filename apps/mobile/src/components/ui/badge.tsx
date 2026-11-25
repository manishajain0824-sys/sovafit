// The one badge (approved LG6 board): a centred 26 pt pill or tag, its label 13 pt / 800 on a fixed line height, which
// grows with the phone's text size up to 1.3×. Pressable ones keep a 44 pt tap area through hitSlop, not paint.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle, type ColorValue } from 'react-native';
import { BADGE_MAX_FONT_SCALE, badgeColours, badgeHitSlop, badgeMetrics, type ExerciseTone, type NamedBadgeTone } from '@/lib/badge-style';
import { dynamicColor } from '@/theme/dynamic-color';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';

export type BadgeTone = NamedBadgeTone | ExerciseTone;

export function Badge({
  label,
  tone = 'drop',
  shape = 'pill',
  weight = 800,
  testID,
  accessibilityLabel,
  onPress,
  onLongPress,
  icon,
  style,
}: {
  label: string;
  tone?: BadgeTone;
  /** 'pill' for W / F / ↓ Drop and chips; 'tag' (rounded square) for an exercise's A1 / B1. */
  shape?: 'pill' | 'tag';
  weight?: 700 | 800;
  testID?: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  /** A small icon before the label ("Locked"). */
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { fontScale } = useWindowDimensions();
  const m = badgeMetrics(fontScale);
  const [width, setWidth] = useState(m.height);
  const colours =
    typeof tone === 'object'
      ? { backgroundColor: tone.fill, borderColor: tone.accent, borderWidth: 1.5 }
      : { backgroundColor: TONE_FILL[tone], borderColor: 'transparent', borderWidth: 0 };
  // Label colour per theme from badgeColours (contrast-tested): exercise tags keep dark text on their pastel in Dark.
  const ink = dynamicColor(badgeColours(tone, 'light').ink, badgeColours(tone, 'dark').ink);
  const body = (
    <>
      {icon}
      <Text
        maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE}
        numberOfLines={1}
        // In a narrow column (the set table's tags) the label shrinks to fit rather than run over its neighbours.
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        style={[styles.text, { fontSize: 13, lineHeight: 16, color: ink, fontFamily: fontFamilyFor('sans', weight) }]}
      >
        {label}
      </Text>
    </>
  );
  const frame = [
    styles.badge,
    colours,
    { minHeight: m.height, minWidth: m.height, borderRadius: shape === 'pill' ? m.height / 2 : 7 },
    style,
  ];
  if (!onPress && !onLongPress) {
    return (
      <View testID={testID} accessible={accessibilityLabel !== undefined} accessibilityLabel={accessibilityLabel} style={frame}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={badgeHitSlop(m.height, width)}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [frame, pressed && { opacity: pressedOpacity }]}
    >
      {body}
    </Pressable>
  );
}

const TONE_FILL: Record<Exclude<BadgeTone, ExerciseTone>, ColorValue> = {
  drop: palette.drop,
  surface: palette.surface,
  ink: palette.ink,
  tape: palette.tape,
  blue: palette.blue,
  bg: palette.bg,
};

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'center', maxWidth: '100%', paddingHorizontal: 8, gap: 4 },
  text: { flexShrink: 1, textAlign: 'center', includeFontPadding: false },
});
