// Progress: the "Your <year> climb" card (January only, until 31 January) and, all year, the client's own goal for
// this year once they set one on the story (saved on this phone only). No recap, no card: never zeros as facts.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { goalProgress, localToday, recapSummary } from '@caltracker/shared';
import { Card } from '@/components/ui';
import { useSession } from '@/lib/session';
import { useRecapGoal, useYearRecap } from '@/lib/use-year-recap';
import { TITLE_MAX_SCALE } from '@/lib/large-text';
import { countDoneSince } from '@/lib/year-recap-api';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';
import owl from '../../../assets/images/sova/coach-new-year.png';

export function YearRecapProgressCard() {
  const state = useYearRecap();
  const { colors, text } = useTheme();
  if (state.status !== 'ready') return null;
  const p = recapSummary(state.recap).progress;
  return (
    <Card variant="hero" testID="year-recap-card">
      <View style={styles.row}>
        <View style={styles.flex}>
          <View style={[styles.chip, { backgroundColor: colors.ink }]}>
            <Text maxFontSizeMultiplier={TITLE_MAX_SCALE} style={[styles.chipText, { color: colors.bg }]}>{p.chip.toUpperCase()}</Text>
            <Text maxFontSizeMultiplier={TITLE_MAX_SCALE} style={[styles.chipText, { color: colors.bg, opacity: 0.8 }]}>{p.chipText.toUpperCase()}</Text>
          </View>
          <Text style={[text('sectionHeading'), styles.title]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
            {p.title}
          </Text>
          <Text style={text('caption')}>{p.line}</Text>
          <Pressable onPress={() => router.push('/year-recap')} style={[styles.watch, { backgroundColor: colors.ink }]} accessibilityRole="button" testID="year-recap-watch">
            <Text style={[styles.watchText, { color: colors.bg }]}>{p.watch}</Text>
          </Pressable>
        </View>
        <Image source={owl} style={styles.owl} resizeMode="contain" accessible={false} />
      </View>
    </Card>
  );
}

export function YearGoalRow() {
  const year = Number(localToday().slice(0, 4));
  const { goal } = useRecapGoal(year);
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const { colors, text } = useTheme();
  const [done, setDone] = useState<number | null>(null);
  useEffect(() => {
    if (goal === null || !userId || !workspaceId) return;
    let alive = true;
    void countDoneSince(userId, workspaceId, year)
      .then((n) => alive && setDone(n))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [goal, userId, workspaceId, year]);
  if (goal === null) return null;
  const g = goalProgress({ year, workouts: goal }, done ?? 0);
  return (
    <Card testID="year-goal-row">
      <Text style={text('sectionHeading')}>{g.title}</Text>
      {/* No count read yet: no "0 done" shown as a fact. */}
      {done !== null ? <Text style={text('caption')}>{g.sub}</Text> : null}
      <View style={[styles.track, { backgroundColor: colors.line }]}>
        {done !== null ? <View style={[styles.fillBar, { width: `${Math.max(3, g.fraction * 100)}%`, backgroundColor: colors.primary }]} /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1, gap: 6, alignItems: 'flex-start' },
  chip: { flexDirection: 'row', gap: 6, borderRadius: 999, paddingVertical: 3, paddingHorizontal: 8 },
  chipText: { fontFamily: fontFamilyFor('sans', 800), fontSize: 10.5, letterSpacing: 0.8 },
  title: { fontFamily: fontFamilyFor('serif', 700) },
  watch: { marginTop: 4, borderRadius: 999, paddingVertical: 9, paddingHorizontal: 16 },
  watchText: { fontFamily: fontFamilyFor('sans', 800), fontSize: 14 },
  owl: { width: 86, height: 86 },
  track: { height: 6, borderRadius: 3, marginTop: 8, overflow: 'hidden' },
  fillBar: { height: 6, borderRadius: 3 },
});
