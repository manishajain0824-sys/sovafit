import type { Href } from 'expo-router';
import { useMemo, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { androidSubLines } from '@/lib/android-layout';
import {
  bestsRow,
  consistencyRow,
  foodPeriodDays,
  foodPeriodSummary,
  foodTile,
  localToday,
  progressHeadline,
  strengthTile,
  zooRow,
} from '@caltracker/shared';
import { HeaderIcons } from '@/components/today/header-icons';
import { Card, IconTile, OfflineTitle, Pill, Screen, SectionLabel } from '@/components/ui';
import { ladderText } from '@/components/ui/painter-style';
import { AppleIcon, BarsIcon, ChevronRight, ClockIcon, PawIcon, TrendIcon, TrophyIcon } from '@/components/today/icons';
import { useLargeText } from '@/lib/use-large-text';
import { buildProgress } from '@/lib/progress';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { metricsTile } from '@/lib/metrics-view';
import { PROGRESS_GRID_STYLE, PROGRESS_TILE_STYLE, progressTileCardStyle } from '@/lib/progress-tile-layout';
import { useProgressFacts } from '@/lib/use-progress-facts';
import { weekStatBoxes } from '@/lib/week-stat-boxes';
import { useBody, useFoodRange, useMetrics, useMyFlags, usePullRefresh } from '@/lib/use-progress-data';
import { YouFlagsCard } from '@/components/flags/you-flags-card';
import { YearGoalRow, YearRecapProgressCard } from '@/components/year-recap/progress-card';
import { PROGRESS_PHOTOS_ENABLED } from '@/lib/progress-photos-flag';
import { ProgressPhotosCard } from '@/components/progress/photos-card';
import { useSession } from '@/lib/session';
import { useUnits } from '@/lib/use-units';
import { usePushOnce } from '@/lib/use-push-once';
import { zooHref } from '@/lib/zoo-href';
import { palette, pressedOpacity, TITLE_MAX_SCALE } from '@/theme/theme';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';

type RowModel = { key: string; title: string; value: string; sub: string; href: Href; testID: string; achievement?: boolean };

/**
 * You (was Progress until build 14; the route stays /progress so links and pushes keep working).
 * Progress (TH4; approved Progress board, 2026-11-19): THIS WEEK as the copper hero (workouts, new PRs and the streak
 * as big serif numbers, then the week's sentence), the coach's goal, then the six sections in one card of tiles (Strength, Metrics, Personal bests, Consistency, Zoo book, Food), each with its key number.
 * The streak, bests, stickers and week come from the shared progressFacts (the same numbers as Today, Consistency and
 * the Zoo book); while the latest workout is still syncing they say "Updating…". Every number is the copy saved on
 * the phone first, so it shows with no signal.
 */
export default function ProgressScreen() {
  const { text, space, colors, scheme } = useTheme();
  const large = useLargeText();
  const subLines = androidSubLines(Platform.OS, useWindowDimensions().fontScale);
  // A fast double tap on a box or a tile opens one page, not two (the app's tap guard).
  const push = usePushOnce();
  const units = useUnits() ?? 'lb';
  const coach = useCoachProfile();
  const { workspace } = useSession();
  const { refreshKey, refreshing, onRefresh } = usePullRefresh();
  const { facts, hub, album } = useProgressFacts(refreshKey);
  const body = useBody(refreshKey);
  const food = useFoodRange(refreshKey);
  const metrics = useMetrics(refreshKey);
  const flags = useMyFlags(refreshKey);
  const today = localToday();
  const offline = [hub, album, body, food, metrics].some((l) => l.status === 'offline');

  const model = useMemo(() => {
    const h = hub.data;
    const everTrained = (h?.finished.length ?? 0) > 0;
    const bodyModel = body.data ? buildProgress(body.data, '3m', units, today) : null;
    const foodWeek = food.data ? foodPeriodSummary(food.data.meals, food.data.targets, foodPeriodDays('week', today), today, food.data.temps) : null;
    const rows: RowModel[] = [
      { key: 'strength', title: 'Strength', ...(h ? strengthTile(h.exercises, units, today) : loading), href: '/progress-detail/strength', testID: 'progress-strength' },
      { key: 'metrics', title: 'Metrics', ...(metrics.data ? metricsTile(metrics.data, units, today) : loading), href: '/progress-detail/metrics', testID: 'progress-metrics' },
      { key: 'bests', achievement: true, title: 'Personal bests', ...(bestsRow(facts) ?? loading), href: '/progress-detail/bests', testID: 'progress-bests' },
      { key: 'consistency', title: 'Consistency', ...(consistencyRow(facts, everTrained) ?? loading), href: '/progress-detail/consistency', testID: 'progress-consistency' },
      { key: 'zoo', achievement: true, title: 'Zoo book', ...(zooRow(facts) ?? loading), href: zooHref(), testID: 'progress-zoo' },
      {
        key: 'food',
        title: 'Food',
        ...(foodWeek
          ? foodTile({ hitDays: foodWeek.hitDays, loggedDays: foodWeek.proteinLoggedDays, mealCount: foodWeek.mealCount, hasProteinTarget: foodWeek.proteinDays !== null })
          : loading),
        href: '/progress-detail/food',
        testID: 'progress-food',
      },
    ];
    return { headline: progressHeadline(facts, everTrained), goal: bodyModel?.goal ?? null, rows };
  }, [hub.data, body.data, food.data, metrics.data, units, today, facts]);

  const coachName = coach?.name.split(' ')[0] ?? 'your coach';

  const week = facts.week;
  const stats = week && !facts.updating ? weekStatBoxes(week) : null;
  const rows = model.rows;

  return (
    <Screen inTabs refreshing={refreshing} onRefresh={onRefresh}>
      <View style={[styles.titleRow, { gap: space[2] }]}>
        <View style={styles.titleFlex}>
          <OfflineTitle offline={offline}>
            <Text style={text('screenTitle')} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
              You
            </Text>
          </OfflineTitle>
        </View>
        <HeaderIcons idPrefix="you" />
      </View>
      <YearRecapProgressCard />
      <YearGoalRow />

      <SectionLabel>This week</SectionLabel>
      <Card variant="hero" testID="progress-week-card">
        {stats ? (
          <View style={[styles.statRow, large && styles.statRowStack, { gap: space[2] }]}>
            {/* Each box is a button to the page with that number in full (week-stat-boxes.ts); at rest it looks as before. */}
            {stats.map((st) => (
              <Pressable
                key={st.small}
                testID={st.testID}
                onPress={() => push(st.href)}
                accessibilityRole="button"
                accessibilityLabel={st.label}
                accessibilityHint={st.hint}
                style={({ pressed }) => [!large && styles.stat, pressed && { opacity: pressedOpacity }]}
              >
                <Card variant="nested" style={styles.statCard}>
                  <View style={[styles.statInner, large && styles.statInnerStack]}>
                    <Text style={[text('bigNumber'), styles.statBig]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.4}>
                      {st.big}
                    </Text>
                    <Text style={[text('caption'), styles.statSmall, large && styles.statSmallStack]}>
                      {st.small}
                    </Text>
                  </View>
                </Card>
              </Pressable>
            ))}
          </View>
        ) : null}
        <Text style={[text('sectionHeading'), styles.sentence]} testID="progress-week" accessibilityLiveRegion="polite">
          {week && !facts.updating && week.sentence
            ? week.sentence
            : model.headline
              ? [model.headline.strong, model.headline.rest].filter(Boolean).join(' · ')
              : ' '}
        </Text>
      </Card>

      <SectionLabel>Injuries and goal</SectionLabel>
      {/* Injuries & limitations (coach Luca's request, mockup approved 2026-11-24): below This week. */}
      <YouFlagsCard flags={flags.data} loading={flags.status === 'loading'} />

      {/* Progress photos (owner, 14 Dec): only with a coach, since only the coach sees them. */}
      {workspace && PROGRESS_PHOTOS_ENABLED ? <ProgressPhotosCard /> : null}

      {model.goal ? (
        <Card variant="row" testID="progress-goal" style={{ gap: space[3] }}>
          <IconTile>
            <TrophyIcon color={colors.primary} />
          </IconTile>
          <View style={styles.flex}>
            <Text style={[text('caption'), styles.muted]}>{`Goal · set by ${coachName}`}</Text>
            <Text style={[text('sectionHeading'), styles.goalTitle]} testID="goal-text">
              {model.goal.text}
            </Text>
            {model.goal.date ? (
              <Text style={[text('caption'), styles.muted]} testID="goal-date">
                {`Target date ${model.goal.date}`}
              </Text>
            ) : null}
          </View>
          {model.goal.countdown ? <Pill testID="goal-countdown" variant="action" label={model.goal.countdown} /> : null}
        </Card>
      ) : null}

      <SectionLabel>Progress</SectionLabel>
      <View style={[styles.grid, { gap: space[2.5] }]}>
        {rows.map((r) => {
          const split = r.key === 'strength' ? splitWeight(r.value) : null;
          const Icon = TILE_ICONS[r.key];
          return (
            <Pressable
              key={r.key}
              testID={r.testID}
              onPress={() => push(r.href)}
              accessibilityRole="button"
              accessibilityLabel={`${r.title}: ${r.value}, ${r.sub}`}
              accessibilityHint={`Opens ${r.title}`}
              style={({ pressed }) => [styles.tile, large && styles.tileFull, pressed && { opacity: pressedOpacity }]}
            >
              <Card variant="tile" style={[progressTileCardStyle(r.key), { gap: 2 }]}>
                <View style={styles.tileHead}>
                  {Icon ? <Icon color={colors.primary} size={18} /> : null}
                  <Text style={[ladderText('cardTitleSmall', scheme), styles.rowTitle]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                    {r.title}
                  </Text>
                  <ChevronRight color={colors.text2} size={16} />
                </View>
                {split ? (
                  <View testID={`${r.testID}-value`} accessible accessibilityLabel={r.value}>
                    <Text style={[text('sectionHeading'), styles.liftName]} numberOfLines={large ? undefined : 2}>
                      {split.name}
                    </Text>
                    <Text style={[text('sectionHeading'), styles.liftWeight]} numberOfLines={large ? undefined : 1}>
                      {split.weight}
                    </Text>
                  </View>
                ) : (
                  <Text style={[text('sectionHeading'), styles.rowValue]} testID={`${r.testID}-value`} numberOfLines={large ? undefined : 1} adjustsFontSizeToFit={!large} minimumFontScale={0.75}>
                    {r.value}
                  </Text>
                )}
                <Text style={[text('caption'), styles.muted]} testID={`${r.testID}-sub`} numberOfLines={large ? undefined : subLines}>
                  {r.sub}
                </Text>
              </Card>
            </Pressable>
          );
        })}
      </View>
    </Screen>
  );
}

const loading = { value: '…', sub: 'Loading' };

/** The refresh's tile icons (bright orange strokes; light orange on the charcoal Strength tile). */
const TILE_ICONS: Record<string, ((p: { color: string; size?: number }) => ReactNode) | undefined> = {
  strength: TrendIcon,
  metrics: BarsIcon,
  bests: TrophyIcon,
  consistency: ClockIcon,
  zoo: PawIcon,
  food: AppleIcon,
};

/** "Barbell Deadlift 110 lb" → name and weight; null when the value doesn't end in a weight. */
function splitWeight(value: string): { name: string; weight: string } | null {
  const m = /^(.+?)\s+(\d[\d.,]*\s?(?:lb|kg))$/.exec(value);
  return m ? { name: m[1], weight: m[2] } : null;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end' },
  titleFlex: { flexGrow: 1, flexShrink: 0 },
  muted: { color: palette.text2 },
  statRow: { flexDirection: 'row' },
  stat: { flex: 1 },
  // Fills its button, so the three boxes stay the same height when one caption wraps.
  statCard: { flexGrow: 1 },
  statRowStack: { flexDirection: 'column' },
  statInner: { alignItems: 'center' },
  statInnerStack: { flexDirection: 'row', justifyContent: 'center', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8 },
  statSmallStack: { flexShrink: 1 },
  tileFull: { flexBasis: '100%' },
  statBig: { fontSize: 26 },
  statSmall: { textAlign: 'center', color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  sentence: { fontSize: 16 },
  goalTitle: { fontSize: 16 },
  // The six sections: separate small cards, two per row (rule 20: all treated alike).
  grid: PROGRESS_GRID_STYLE,
  tile: PROGRESS_TILE_STYLE,
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowTitle: { flex: 1 },
  rowValue: { fontSize: 20, fontFamily: fontFamilyFor('sans', 800) },
  liftName: { fontSize: 16 },
  liftWeight: { fontSize: 24, fontFamily: fontFamilyFor('sans', 800), marginTop: 2 },
});
