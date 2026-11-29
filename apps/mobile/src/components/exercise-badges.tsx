// The coach's "Each side" and "Tempo 3-1-1-0" badges under an exercise's name (and "Added today" on an exercise added
// for this session only), then the one line explaining them.
// What they say comes from the shared exerciseBadges; this only draws them (the logging pages, the plan and the
// workout preview, and the coach's live view, which is the logging pages read only). The workout preview shows the
// chips only (showHelp false): its row's screen-reader label still says the help line.
import { StyleSheet, Text, View } from 'react-native';
import { Badge } from '@/components/ui/badge';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

export function ExerciseBadges({
  badges,
  help,
  testID,
  logging = false,
  showHelp = true,
}: {
  badges: readonly string[];
  help: string | null;
  testID: string;
  /** On the logging pages: their slightly bigger text. */
  logging?: boolean;
  /** False: the chips without the line explaining them (the workout preview). */
  showHelp?: boolean;
}) {
  const theme = useTheme();
  const text = logging ? theme.logText : theme.text;
  const { space } = theme;
  if (badges.length === 0) return null;
  return (
    <View testID={testID} style={{ gap: space[2] }}>
      <View style={[styles.row, { gap: space[2] }]}>
        {/* The shared 26 pt badge (LG6 board): the same size on single exercises and supersets. */}
        {badges.map((b) => (
          <Badge key={b} testID={`${testID}-badge`} label={b} tone={b.startsWith('Tempo') || b.startsWith('Added') ? 'surface' : 'drop'} weight={700} style={styles.start} />
        ))}
      </View>
      {help && showHelp ? (
        <Text testID={`${testID}-help`} style={[text('body'), styles.help]}>
          {help}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap' },
  start: { alignSelf: 'flex-start' },
  help: { color: palette.text2 },
});
