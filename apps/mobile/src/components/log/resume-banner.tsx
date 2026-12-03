import { Pressable, StyleSheet, Text } from 'react-native';
import { palette, pressedOpacity, smallPrimary } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** "Resume {name}" at the top of Today and Workouts while a workout is in progress. */
export function ResumeBanner({ name, onPress }: { name: string; onPress: () => void }) {
  const { text, space, radius } = useTheme();
  return (
    <Pressable
      testID="resume-banner"
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.resume,
        { borderRadius: radius.card, padding: space[4.5], gap: space[1] },
        pressed && styles.pressed,
      ]}
    >
      <Text style={[text('caption'), styles.on]}>Workout in progress</Text>
      <Text style={[text('sectionHeading'), styles.on]}>{`Resume ${name}`}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The page's one main action while a workout is going: the copper (primary) banner.
  resume: { backgroundColor: smallPrimary },
  pressed: { opacity: pressedOpacity },
  on: { color: palette.onPrimary },
});
