// A superset exercise's number on its colour (approved logger-changes board): "1" on blue, "2" on orange, "3" on teal,
// "4" on olive (yellow in Dark). Replaces the A1 / B1 tags; the number always shows, so colour is never the only cue.
import { StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { BADGE_MAX_FONT_SCALE, EXERCISE_DOT_SIZE, badgeMetrics, exerciseMark } from '@/lib/badge-style';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';

export function ExerciseDot({
  index,
  testID,
  dim = false,
  style,
}: {
  /** The exercise's place in the superset (0 = the first). */
  index: number;
  testID?: string;
  /** Greyed (an exercise that can't be chosen in a menu): the row says why. */
  dim?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { fontScale } = useWindowDimensions();
  const size = Math.max(EXERCISE_DOT_SIZE, badgeMetrics(fontScale).height);
  const mark = exerciseMark(index);
  return (
    <View
      testID={testID}
      // The number is read with the exercise's name wherever the dot sits; on its own it says "Exercise 2".
      accessible
      accessibilityLabel={`Exercise ${mark.number}`}
      style={[styles.dot, { width: size, height: size, borderRadius: size / 2, backgroundColor: palette[mark.token] }, dim && styles.dim, style]}
    >
      <Text maxFontSizeMultiplier={BADGE_MAX_FONT_SCALE} style={[styles.number, { color: palette.onExercise }]}>
        {mark.number}
      </Text>
    </View>
  );
}

/** The exercise's colour, for a stripe or a bar beside its rows. */
export function exerciseColour(index: number) {
  return palette[exerciseMark(index).token];
}

const styles = StyleSheet.create({
  dot: { alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  number: { fontFamily: fontFamilyFor('sans', 800), fontSize: 14, lineHeight: 17, includeFontPadding: false },
  dim: { opacity: 0.5 },
});
