import { StyleSheet, Text, View } from 'react-native';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import { Card } from '@/components/ui';
import { Divider } from '@/components/ui/divider';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { useLargeText } from '@/lib/use-large-text';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

// As the rest of the logger's words.
const cap = { maxFontSizeMultiplier: logMaxFontScale(1.6) } as const;

/**
 * A skipped AMRAP, read only (drawing 29 Dec, A): no score, the reps of one round, nothing to tap. No superset strip,
 * tools, sets, Swap or menu. The footer is the step's own.
 */
export function AmrapSkipped({ label, rows }: { label: string; rows: ReadonlyArray<{ id: string; name: string; reps: number; detail: ExerciseDetail | undefined }> }) {
  const { logText, space } = useTheme();
  const large = useLargeText();
  return (
    <View testID="amrap-skipped" style={{ gap: space[3.5] }}>
      <Card variant="hero" style={{ padding: space[4.5], gap: space[1] }}>
        <Text {...cap} style={[logText('caption'), styles.kicker]}>{label}</Text>
        <Text {...cap} numberOfLines={1} adjustsFontSizeToFit style={styles.serifBig}>Skipped</Text>
        <Text {...cap} style={[logText('body'), styles.soft]}>No score. Nothing here can be changed.</Text>
      </Card>
      <Card variant="l1" accent style={{ paddingHorizontal: space[4], paddingTop: space[2], paddingBottom: 6, gap: 0 }}>
        <Text {...cap} style={[logText('body'), styles.strong, styles.title]}>One round</Text>
        {rows.map((r) => (
          <View key={r.id} accessible style={styles.row}>
            <Divider edge="top" />
            <ExerciseThumb name={r.name} detail={r.detail} testID={`amrap-skipped-thumb-${r.id}`} size={48} rounded={12} />
            {/* Largest text: the name over its reps, so no name breaks inside a word. */}
            <View style={large ? styles.stacked : styles.line}>
              <Text {...cap} style={[logText('body'), styles.strong, !large && styles.flex]}>{r.name}</Text>
              <Text {...cap} style={styles.reps}>{`${r.reps} ${r.reps === 1 ? 'rep' : 'reps'}`}</Text>
            </View>
          </View>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  kicker: { color: palette.copperText, letterSpacing: 0.5, textTransform: 'uppercase', fontFamily: fontFamilyFor('sans', 700) },
  serifBig: { fontSize: 44, lineHeight: 52, color: palette.text, fontFamily: fontFamilyFor('serif', 700) },
  soft: { color: palette.text2, fontFamily: fontFamilyFor('sans', 500) },
  strong: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  title: { minHeight: 44, paddingTop: 11 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68 },
  line: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  stacked: { flex: 1, paddingVertical: 8 },
  reps: { fontSize: 20, color: palette.text, fontFamily: fontFamilyFor('sans', 800), fontVariant: ['tabular-nums'] },
});
