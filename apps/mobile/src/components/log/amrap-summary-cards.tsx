import { amrapSummaryCards, type AmrapScore, type AmrapSummaryCard, type WorkoutLogDoc } from '@caltracker/shared';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import { Card } from '@/components/ui';
import { Divider } from '@/components/ui/divider';
import { amrapScores } from '@/lib/amrap-scores-run';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { useSession } from '@/lib/session';
import { useExerciseDetails } from '@/lib/use-exercise-details';
import { SUMMARY_MAX_SCALE } from '@/lib/large-text';
import { useLargeText } from '@/lib/use-large-text';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

// As the rest of the summary: words stop growing here.
const cap = { maxFontSizeMultiplier: SUMMARY_MAX_SCALE } as const;

/** The AMRAP cards of a finished workout, compared with the phone's offline score list. */
export function AmrapSummary({ log, hero }: { log: WorkoutLogDoc; hero: boolean }) {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const [scores, setScores] = useState<AmrapScore[]>([]);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void amrapScores.load(userId).then((l) => alive && setScores(l)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [userId]);
  const cards = useMemo(() => amrapSummaryCards(log, scores), [log, scores]);
  const details = useExerciseDetails(cards.flatMap((c) => c.totals.map((t) => t.exerciseId)));
  return <AmrapSummaryView cards={cards} details={details} hero={hero} />;
}

/** Drawing frame 10: the score, reps in total, and every round time in two columns. `hero`: the first score card is the screen's hero. */
export function AmrapSummaryView({ cards, details, hero }: { cards: readonly AmrapSummaryCard[]; details: Record<string, ExerciseDetail>; hero: boolean }) {
  const { space, logText } = useTheme();
  const large = useLargeText();
  return cards.map((c, n) => {
    const half = Math.ceil(c.times.length / 2);
    const columns = large || c.times.length < 2 ? [c.times] : [c.times.slice(0, half), c.times.slice(half)];
    const top = hero && n === 0;
    return (
      <View key={c.blockId} style={{ gap: space[3] }}>
        <Card testID="summary-amrap-score" variant={top ? 'hero' : 'l1'} style={{ padding: space[4.5], gap: space[2.5] }}>
          <Text {...cap} style={[logText('caption'), styles.caps]}>{c.label}</Text>
          <Text {...cap} testID="summary-amrap-rounds" style={styles.serifBig}>{c.rounds}</Text>
          {c.compare ? <Text {...cap} testID="summary-amrap-compare" style={[logText('caption'), styles.soft]}>{c.compare}</Text> : null}
        </Card>
        <Card testID="summary-amrap-totals" variant="l1" accent style={{ padding: space[3], gap: 0 }}>
          <Text {...cap} style={[logText('body'), styles.strong, styles.title]}>Reps in total</Text>
          {c.totals.map((t) => (
            <View key={t.logExerciseId} accessible style={styles.planRow}>
              <Divider edge="top" />
              <ExerciseThumb name={t.name} detail={details[t.exerciseId]} testID={`summary-amrap-thumb-${t.logExerciseId}`} size={44} rounded={10} />
              <Text {...cap} style={[logText('body'), styles.strong, styles.flex]}>{t.name}</Text>
              <Text {...cap} style={[logText('sectionHeading'), styles.strong]}>{t.total}</Text>
            </View>
          ))}
        </Card>
        {c.times.length > 0 ? (
          <Card testID="summary-amrap-times" variant="l1" accent style={{ padding: space[3], gap: 0 }}>
            <Text {...cap} style={[logText('body'), styles.strong, styles.title]}>Time per round</Text>
            <View style={styles.columns}>
              {columns.map((column, i) => (
                <View key={i} testID={`summary-amrap-column-${i}`} style={styles.flex}>
                  {column.map((t) => (
                    <View key={t.label} accessible accessibilityLabel={t.spoken} style={styles.timeRow}>
                      <Divider edge="top" />
                      <Text {...cap} style={[logText('body'), styles.soft]}>{t.label}</Text>
                      <Text {...cap} style={[logText('body'), styles.strong]}>{t.time}</Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </Card>
        ) : null}
      </View>
    );
  });
}

// The same type and rows as the AMRAP screens (amrap-screen.tsx).
const styles = StyleSheet.create({
  flex: { flex: 1 },
  caps: { color: palette.copperText, letterSpacing: 1, textTransform: 'uppercase', fontFamily: fontFamilyFor('sans', 700) },
  strong: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  soft: { color: palette.text2 },
  serifBig: { fontSize: 40, lineHeight: 48, color: palette.text, fontFamily: fontFamilyFor('serif', 700) },
  title: { minHeight: 32 },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  columns: { flexDirection: 'row', columnGap: 20, alignItems: 'flex-start' },
  timeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8, minHeight: 40 },
});
