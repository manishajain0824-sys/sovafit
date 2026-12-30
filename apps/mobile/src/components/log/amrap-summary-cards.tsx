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
const fixed = { maxFontSizeMultiplier: 1 } as const;

/**
 * What the AMRAP cards show for a workout, compared with the phone's offline score list. The screen loads it once and
 * hands the same data to its cards and to the saved picture.
 */
export function useAmrapSummary(log: WorkoutLogDoc | null) {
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
  const cards = useMemo(() => (log ? amrapSummaryCards(log, scores) : []), [log, scores]);
  const details = useExerciseDetails(cards.flatMap((c) => c.totals.map((t) => t.exerciseId)));
  return { cards, details };
}

/**
 * Drawing frame 10: the score, reps in total, and every round time in two columns. `hero`: the first score card is the
 * screen's hero. `still` (the saved picture): normal text size and layout, whatever the phone.
 */
export function AmrapSummaryView({ cards, details, hero, still }: { cards: readonly AmrapSummaryCard[]; details: Record<string, ExerciseDetail>; hero: boolean; still?: boolean }) {
  const { space, logText, text } = useTheme();
  const largeText = useLargeText();
  const large = largeText && !still;
  const scale = still ? fixed : cap;
  return cards.map((c, n) => {
    const half = Math.ceil(c.times.length / 2);
    const columns = large || c.times.length < 2 ? [c.times] : [c.times.slice(0, half), c.times.slice(half)];
    const top = hero && n === 0;
    return (
      <View key={c.blockId} style={{ gap: space[3] }}>
        <Card testID="summary-amrap-score" variant={top ? 'hero' : 'l1'} style={{ padding: space[4.5], gap: space[2.5] }}>
          <Text {...scale} style={[logText('caption'), styles.caps]}>{c.label}</Text>
          {/* One line that shrinks: at the largest text the score never breaks inside a word. */}
          <Text {...scale} testID="summary-amrap-rounds" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} style={styles.serifBig}>{c.rounds}</Text>
          {c.compare ? <Text {...scale} testID="summary-amrap-compare" style={[logText('caption'), styles.soft]}>{c.compare}</Text> : null}
        </Card>
        <Card testID="summary-amrap-totals" variant="l1" accent style={{ paddingHorizontal: space[3], paddingTop: space[2], paddingBottom: 6, gap: 0 }}>
          <Text {...scale} style={[logText('body'), styles.strong, styles.title]}>Reps in total</Text>
          {c.totals.map((t) => {
            const words = (
              <>
                <Text {...scale} style={[logText('body'), styles.strong, !large && styles.flex]}>{t.name}</Text>
                <Text {...scale} style={styles.total}>{t.total}</Text>
              </>
            );
            return (
              <View key={t.logExerciseId} accessible style={styles.planRow}>
                <Divider edge="top" />
                <ExerciseThumb name={t.name} detail={details[t.exerciseId]} testID={`summary-amrap-thumb-${t.logExerciseId}`} size={44} rounded={10} />
                {/* Largest text: the name over its number, so no name breaks inside a word. */}
                {large ? <View testID={`summary-amrap-total-${t.logExerciseId}`} style={styles.stacked}>{words}</View> : words}
              </View>
            );
          })}
        </Card>
        {c.times.length > 0 ? (
          <Card testID="summary-amrap-times" variant="l1" accent style={{ paddingHorizontal: space[3], paddingVertical: space[2], gap: 0 }}>
            <Text {...scale} style={[logText('body'), styles.strong, styles.title]}>Time per round</Text>
            <View style={styles.columns}>
              {columns.map((column, i) => (
                <View key={i} testID={`summary-amrap-column-${i}`} style={styles.flex}>
                  {column.map((t, row) => (
                    <View key={t.label} accessible accessibilityLabel={t.spoken} style={styles.timeRow}>
                      {/* The picture has no line above a column's first rows: two of them side by side, one alone. */}
                      {row >= (columns.length > 1 ? 2 : 1) ? <Divider edge="top" /> : null}
                      <Text {...scale} style={[text('body'), styles.strong]}>{t.label}</Text>
                      <Text {...scale} style={[logText('body'), styles.time]}>{t.time}</Text>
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
  title: { minHeight: 44, paddingTop: 11 },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  columns: { flexDirection: 'row', columnGap: 20, alignItems: 'flex-start' },
  stacked: { flex: 1, paddingVertical: 8 },
  total: { fontSize: 22, color: palette.text, fontFamily: fontFamilyFor('sans', 800), fontVariant: ['tabular-nums'] },
  // alignContent: a wrapping row's one line sits in the middle, not at the top with space under it.
  timeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', justifyContent: 'space-between', columnGap: 8, minHeight: 33 },
  time: { color: palette.text, fontFamily: fontFamilyFor('sans', 800), fontVariant: ['tabular-nums'] },
});
