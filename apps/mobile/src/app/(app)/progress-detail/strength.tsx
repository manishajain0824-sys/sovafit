import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  STRENGTH_RANGES,
  STRENGTH_RANGE_LABELS,
  heaviestSentence,
  strengthLabels,
  heaviestSessionRows,
  heaviestSessions,
  loadStyleOf,
  localToday,
  mostTrained,
  pointsInRange,
  strengthStats,
  type StrengthRange,
} from '@caltracker/shared';
import { EmptyChart } from '@/components/charts/empty-chart';
import { LineChart } from '@/components/charts/line-chart';
import { LoadState, SectionHeader, Segmented } from '@/components/progress/parts';
import { StrengthPicker } from '@/components/progress/strength-picker';
import { Card, Pill, Screen, SectionLabel } from '@/components/ui';
import { chipStyle } from '@/components/ui/painter-style';
import { readLastExercise, rememberLastExercise } from '@/lib/progress-hub-api';
import { useSession } from '@/lib/session';
import { chartModel, keepTimesTogether } from '@/lib/strength-logic';
import { stackedFill, stackWhenLarge } from '@/lib/large-text';
import { useLargeText } from '@/lib/use-large-text';
import { useHub, usePullRefresh } from '@/lib/use-progress-data';
import { useUnits } from '@/lib/use-units';
import { pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useStacked } from '@/components/today/parts';

/**
 * Strength: one exercise at a time (picked from a searchable list, or a chip for the three most trained in the last 3
 * months). It headlines the heaviest weight lifted, with the estimated 1-rep max second (product owner, 2026-11-19,
 * the same numbers the coach sees), one plain sentence, the heaviest weight per session over 1 month, 3 months or all
 * time, and the recent sessions with "Heaviest yet" tags. The last exercise picked is remembered on the phone.
 */
export default function StrengthScreen() {
  const { text, space, scheme, colors } = useTheme();
  const stacked = useStacked();
  const large = useLargeText();
  const params = useLocalSearchParams<{ exercise?: string }>();
  const userId = useSession().session?.user.id ?? null;
  const units = useUnits() ?? 'lb';
  const pull = usePullRefresh();
  const hub = useHub(pull.refreshKey);
  const [chosen, setChosen] = useState<string | null>(typeof params.exercise === 'string' ? params.exercise : null);
  const [range, setRange] = useState<StrengthRange>('3m');
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const today = localToday();

  // The exercise from last time, unless a Personal best row opened this screen on one.
  useEffect(() => {
    if (!userId || params.exercise) return;
    let alive = true;
    void readLastExercise(userId).then((id) => {
      if (alive && id) setChosen((c) => c ?? id);
    });
    return () => {
      alive = false;
    };
  }, [userId, params.exercise]);

  const exercises = useMemo(() => hub.data?.exercises ?? [], [hub.data]);
  const chips = useMemo(() => mostTrained(exercises, today), [exercises, today]);
  const exercise = exercises.find((e) => e.exerciseId === chosen) ?? chips[0] ?? exercises[0] ?? null;

  const choose = (id: string) => {
    setChosen(id);
    setPicked(null);
    if (userId) rememberLastExercise(userId, id);
  };

  const view = useMemo(() => {
    if (!exercise || !hub.data) return null;
    const style = loadStyleOf(exercise.name);
    // "Heaviest yet" looks at the whole history; the numbers, chart and sentence at the chosen range.
    const all = heaviestSessions(exercise.points, style);
    const inRange = pointsInRange(all, range, today);
    return {
      labels: strengthLabels(style),
      assisted: style === 'assisted',
      stats: strengthStats(inRange, units, style, today),
      line: heaviestSentence(exercise.name, inRange, units, style, today, inRange.length === all.length),
      chart: chartModel(exercise.name, inRange, style, units, today, range),
      sessions: heaviestSessionRows(all, units, style, today).slice(0, 5),
    };
  }, [exercise, hub.data, range, units, today]);
  const readout = view && view.chart.points.length > 0 ? (view.chart.points[Math.min(picked ?? view.chart.points.length - 1, view.chart.points.length - 1)]?.label ?? '') : '';

  return (
    <Screen refreshing={pull.refreshing} onRefresh={pull.onRefresh}>
      <View style={{ gap: space[3.5] }}>
        <SectionHeader title="Strength" offline={hub.status === 'offline' && hub.data !== null} />
        <LoadState status={hub.status} hasData={hub.data !== null} onRetry={pull.onRefresh} busy={pull.refreshing} />

        {hub.data && !exercise ? (
          <Text style={text('body')} testID="progress-empty">
            Log a workout with weights and your lifts will be charted here.
          </Text>
        ) : null}

        {exercise && view ? (
          <>
            <Pressable
              testID="strength-picker"
              onPress={() => setPicking(true)}
              accessibilityRole="button"
              accessibilityLabel={`Exercise: ${exercise.name}. Change`}
              accessibilityHint="Opens the list of your exercises"
              style={({ pressed }) => pressed && { opacity: pressedOpacity }}
            >
              <Card variant="l1" style={[styles.pickerButton, stackWhenLarge(large)]}>
                <View style={[styles.grow, stackedFill(large)]}>
                  <Text style={text('caption')}>Exercise</Text>
                  <Text style={text('sectionHeading')}>{exercise.name}</Text>
                </View>
                <Text style={text('sectionHeading')}>Change ▾</Text>
              </Card>
            </Pressable>

            {chips.length > 1 ? (
              <View style={{ gap: space[2] }}>
                <Text style={text('caption')}>Your most trained</Text>
                <View style={[styles.chips, { gap: space[2] }]}>
                  {chips.map((c) => {
                    const on = c.exerciseId === exercise.exerciseId;
                    const chip = chipStyle(on, scheme);
                    return (
                      <Pressable
                        key={c.exerciseId}
                        testID={`progress-exercise-${c.name}`}
                        onPress={() => choose(c.exerciseId)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        hitSlop={chip.hitSlop}
                        style={({ pressed }) => [chip.box, pressed && { opacity: pressedOpacity }]}
                      >
                        <Text style={chip.text}>{c.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Side by side; one column at large text sizes so neither number is squeezed. */}
            <View style={[stacked ? null : styles.tiles, { gap: space[3] }]}>
              <View
                testID="strength-value"
                accessible
                accessibilityLabel={`${view.labels.tile}: ${view.stats.heaviest ?? 'none'}${view.stats.change ? `, ${view.stats.change.text}` : ''}`}
                style={[!stacked && styles.half]}
              >
                <Card variant="tile" style={{ gap: space[1] }}>
                <Text style={text('caption')}>{view.labels.tile}</Text>
                <Text style={text('bigNumber')} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.4}>
                  {view.stats.heaviest ?? '–'}
                </Text>
                {view.stats.change ? <Text style={[text('sectionHeading'), { color: colors.text }]}>{view.stats.change.text}</Text> : null}
                </Card>
              </View>
              <View
                testID="strength-e1rm"
                accessible
                accessibilityLabel={`Estimated 1-rep max: ${view.stats.e1rm ?? 'none'}, ${view.stats.e1rmDetail}`}
                style={[!stacked && styles.half]}
              >
                <Card variant="tile" style={{ gap: space[1] }}>
                <Text style={text('caption')}>Estimated 1-rep max</Text>
                <Text style={text('bigNumber')} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.4}>
                  {view.stats.e1rm ?? '–'}
                </Text>
                <Text style={text('caption')}>{view.stats.e1rmDetail}</Text>
                </Card>
              </View>
            </View>
            <Text style={text('body')} testID="strength-summary">
              {view.line}
            </Text>

            <Card variant="hero">
              {view.chart.points.length > 0 ? (
                <LineChart
                  resetKey={`${exercise.exerciseId}-${range}`}
                  testID="strength-chart"
                  points={view.chart.points}
                  xDomain={view.chart.xDomain}
                  title={view.chart.summary}
                  yLabel={view.chart.yLabel}
                  xLabel={view.chart.xLabel}
                  onPick={setPicked}
                />
              ) : (
                <EmptyChart testID="strength-chart-empty" />
              )}
              {readout ? (
                <Text style={text('caption')} accessibilityLiveRegion="polite" testID="strength-readout">
                  {readout}
                </Text>
              ) : null}
              <Segmented
                label="Time range"
                testIDPrefix="strength-range"
                kit
                fit={large}
                options={STRENGTH_RANGES.map((r) => ({ key: r, label: STRENGTH_RANGE_LABELS[r] }))}
                value={range}
                onChange={(r) => {
                  setRange(r);
                  setPicked(null);
                }}
              />
            </Card>

            {view.sessions.length > 0 ? (
              <View style={{ gap: space[2] }}>
                <SectionLabel>Recent sessions</SectionLabel>
                {view.sessions.map((s) => (
                  <View
                    key={s.key}
                    accessible
                    accessibilityLabel={s.label}
                    testID={`strength-session-${s.key}`}
                    style={{ minHeight: 44 }}
                  >
                    <Card variant="row" style={stackWhenLarge(large)}>
                    <View style={[styles.grow, stackedFill(large)]}>
                      <Text style={text('sectionHeading')}>{view.assisted ? keepTimesTogether(s.set) : s.set}</Text>
                      <Text style={text('caption')}>{s.meta}</Text>
                    </View>
                    {s.heaviestYet ? (
                      <Pill label={view.labels.yet} variant="neutral" testID="strength-heaviest-yet" />
                    ) : null}
                    </Card>
                  </View>
                ))}
              </View>
            ) : null}

            <StrengthPicker
              visible={picking}
              exercises={exercises}
              selectedId={exercise.exerciseId}
              units={units}
              onClose={() => setPicking(false)}
              onPick={(id) => {
                choose(id);
                setPicking(false);
              }}
            />
          </>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  pickerButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  tiles: { flexDirection: 'row' },
  half: { flex: 1, minWidth: 0 },
});
