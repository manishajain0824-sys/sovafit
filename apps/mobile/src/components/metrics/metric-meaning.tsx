import { StyleSheet, Text, View } from 'react-native';
import { TYPICAL_NEEDS_DOB, hasTypicalRange, typicalRangeLines, type AnyMetricDefinition, type TypicalSex } from '@caltracker/shared';
import { TextButton } from '@/components/ui';
import { Divider } from '@/components/ui/divider';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * "Your trend" (approved mock-up "HRV meaning", 8 Dec): one sentence from the client's own entries, between the row
 * and the chart. Nothing when there is nothing to say yet.
 */
export function MetricTrend({ line, testID }: { line: string | null; testID: string }) {
  const { text } = useTheme();
  if (!line) return null;
  return (
    <View style={styles.trend}>
      <Text style={[text('caption'), styles.overline]}>Your trend</Text>
      <Text style={text('body')} testID={testID}>
        {line}
      </Text>
    </View>
  );
}

/**
 * Under the chart, for resting heart rate, VO2 max and body fat only: "Typical for your age" with its source. Only the
 * line for the client's sex when they set Female or Male in Profile, women's and men's otherwise. `age`: undefined
 * while the date of birth loads (the section waits), null when there is none.
 */
export function MetricTypical({ def, age, sex }: { def: AnyMetricDefinition; age: number | null | undefined; sex: TypicalSex | null }) {
  const { text, space } = useTheme();
  if (def.custom || !hasTypicalRange(def.key) || age === undefined) return null;
  const typical = age === null ? null : typicalRangeLines(def.key, def, age, sex);
  return (
    <View style={[styles.section, { gap: space[2], paddingVertical: space[3.5] }]} testID={`metric-typical-${def.key}`}>
      <Divider edge="top" />
      <Text style={text('sectionHeading')} accessibilityRole="header">
        Typical for your age
      </Text>
      {typical ? (
        <>
          {typical.lines.map((l) => (
            <Text key={l} style={text('body')}>
              {l}
            </Text>
          ))}
          <Text style={text('caption')}>{typical.source}</Text>
        </>
      ) : (
        <>
          <Text style={[text('body'), styles.muted]}>{TYPICAL_NEEDS_DOB}</Text>
          <TextButton testID={`metric-add-dob-${def.key}`} title="Add date of birth" align="start" href="/date-of-birth" />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  trend: { gap: 2, paddingBottom: 6 },
  overline: { textTransform: 'uppercase', letterSpacing: 0.7, color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  section: { position: 'relative' },
  muted: { color: palette.text2 },
});
