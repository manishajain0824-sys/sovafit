import { useRouter, type Href } from 'expo-router';
import { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
import { Hero, OfflineTitle, Screen } from '@/components/ui';
import { AppleIcon, BarsIcon, ChevronRight, ClockIcon, PawIcon, TrendIcon, TrophyIcon } from '@/components/today/icons';
import { buildProgress } from '@/lib/progress';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { metricsTile } from '@/lib/metrics-view';
import { useProgressFacts } from '@/lib/use-progress-facts';
import { useBody, useFoodRange, useMetrics, useMyFlags, usePullRefresh } from '@/lib/use-progress-data';
import { YouFlagsCard } from '@/components/flags/you-flags-card';
import { PROGRESS_PHOTOS_ENABLED } from '@/lib/progress-photos-flag';
import { ProgressPhotosCard } from '@/components/progress/photos-card';
import { useSession } from '@/lib/session';
import { useUnits } from '@/lib/use-units';
import { zooHref } from '@/lib/zoo-href';
import { elevatedFill, featureFill, onFeature, onFeature2, orangeOnFeature, palette, pressedOpacity, TITLE_MAX_SCALE } from '@/theme/theme';
import { REFRESH_EXTRA } from '@/theme/light-refresh';
import { fontFamilyFor } from '@/theme/fonts';
import { Divider } from '@/components/ui/divider';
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
  const { text, space, radius, colors, refresh, darkRefresh, restyled, lift } = useTheme();
  const router = useRouter();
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
    const foodWeek = food.data ? foodPeriodSummary(food.data.meals, food.data.targets, foodPeriodDays('week', today), today) : null;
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
  const stats = week && !facts.updating
    ? [
        { big: week.workoutsValue, small: week.planned + week.extra === 1 ? 'workout' : 'workouts' },
        { big: String(week.prs), small: week.prs === 1 ? 'new PR' : 'new PRs' },
        { big: `${week.streak} wk`, small: 'streak' },
      ]
    : null;
  const rows = model.rows;

  return (
    <Screen inTabs refreshing={refreshing} onRefresh={onRefresh}>
      <OfflineTitle offline={offline}>
        <Text style={text('screenTitle')} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
          You
        </Text>
      </OfflineTitle>

      <Hero testID="progress-week-card">
        <Text style={[text('caption'), styles.overline]}>This week</Text>
        {stats ? (
          <View style={[styles.statRow, { gap: space[2] }]}>
            {stats.map((st) => (
              <View key={st.small} style={[styles.stat, refresh && styles.statInset, darkRefresh && styles.statInsetDark, { padding: space[3], borderRadius: radius.input + 2 }]} accessible accessibilityLabel={`${st.big} ${st.small}`}>
                <Text style={[text('bigNumber'), styles.statBig, restyled && styles.statBigRefresh]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.4}>
                  {st.big}
                </Text>
                <Text style={[text('caption'), styles.statSmall]} numberOfLines={1}>
                  {st.small}
                </Text>
              </View>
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
      </Hero>

      {/* Injuries & limitations (coach Luca's request, mockup approved 2026-11-24): below This week. */}
      <YouFlagsCard flags={flags.data} loading={flags.status === 'loading'} />

      {/* Progress photos (owner, 14 Dec): only with a coach, since only the coach sees them. */}
      {workspace && PROGRESS_PHOTOS_ENABLED ? <ProgressPhotosCard /> : null}

      {model.goal ? (
        <View testID="progress-goal" style={[styles.goal, { borderRadius: radius.card, padding: space[4], gap: space[3] }, lift()]}>
          <View style={styles.well}>
            <TrophyIcon color={colors.copperText} />
          </View>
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
          {model.goal.countdown ? (
            <Text testID="goal-countdown" style={[text('caption'), styles.daysTag, { borderRadius: radius.pill, paddingHorizontal: space[2.5] }]}>
              {model.goal.countdown}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Light-theme refresh: the tiles are separate lifted cards with a 12 pt gap; Strength is the charcoal feature card.
          The dark refresh keeps one joined card (its hairline and #39332E dividers), values in the bold sans. */}
      <View style={refresh ? [styles.gridRefresh, { gap: space[3] }] : [styles.grid, { borderRadius: radius.card }, lift()]}>
        {rows.map((r, i) => {
          const feature = refresh && r.key === 'strength';
          // The refresh splits the Strength tile's lift name from its weight ("Barbell Deadlift" / "110 lb"), as the mockup.
          const split = feature || (darkRefresh && r.key === 'strength') ? splitWeight(r.value) : null;
          const Icon = TILE_ICONS[r.key];
          return (
          <Pressable
            key={r.key}
            testID={r.testID}
            onPress={() => router.push(r.href)}
            accessibilityRole="button"
            accessibilityLabel={`${r.title}: ${r.value}, ${r.sub}`}
            accessibilityHint={`Opens ${r.title}`}
            style={({ pressed }) => [
              styles.tile,
              refresh && [styles.tileRefresh, { borderRadius: radius.card }, feature && styles.feature],
              { padding: space[4], gap: 2 },
              refresh && lift(feature ? 'feature' : 'card'),
              pressed && { opacity: pressedOpacity },
            ]}
          >
            {!refresh && i % 2 === 0 ? <Divider edge="right" /> : null}
            {!refresh && i >= 2 ? <Divider edge="top" /> : null}
            <View style={styles.tileHead}>
              {refresh && Icon ? <Icon color={feature ? REFRESH_EXTRA.orangeOnFeature : colors.primary} size={18} /> : null}
              <Text
                style={[
                  text('sectionHeading'),
                  styles.rowTitle,
                  // Refresh: every tile title in dark text (Strength's in light orange on charcoal); today, achievements are copper.
                  refresh ? [styles.rowTitleRefresh, feature && styles.onFeatureAccent] : r.achievement && styles.copper,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit={refresh}
                minimumFontScale={0.8}
              >
                {r.title}
              </Text>
              <ChevronRight color={feature ? REFRESH_EXTRA.onFeature2 : colors.text2} size={16} />
            </View>
            {split ? (
              <View testID={`${r.testID}-value`} accessible accessibilityLabel={r.value}>
                <Text style={[text('sectionHeading'), styles.liftName, styles.onFeatureText]} numberOfLines={2}>
                  {split.name}
                </Text>
                <Text style={[text('sectionHeading'), styles.rowValue, styles.liftWeight, styles.onFeatureText]} numberOfLines={1}>
                  {split.weight}
                </Text>
              </View>
            ) : (
              <Text
                style={[text('sectionHeading'), styles.rowValue, restyled && styles.rowValueRefresh, feature && styles.onFeatureText]}
                testID={`${r.testID}-value`}
                numberOfLines={refresh ? 1 : 2}
                adjustsFontSizeToFit={refresh}
                minimumFontScale={0.75}
              >
                {r.value}
              </Text>
            )}
            <Text style={[text('caption'), styles.muted, feature && styles.onFeatureMuted]} testID={`${r.testID}-sub`} numberOfLines={2}>
              {r.sub}
            </Text>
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
  overline: { textTransform: 'uppercase', letterSpacing: 1.1, color: palette.text2, fontFamily: fontFamilyFor('sans', 800) },
  flex: { flex: 1 },
  muted: { color: palette.text2 },
  copper: { color: palette.copperText },
  statRow: { flexDirection: 'row' },
  stat: { flex: 1, backgroundColor: palette.card },
  statBig: { fontSize: 30 },
  statSmall: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  sentence: { fontSize: 16 },
  goal: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.card },
  goalTitle: { fontSize: 16 },
  well: { width: 36, height: 36, borderRadius: 18, backgroundColor: palette.fill, alignItems: 'center', justifyContent: 'center' },
  daysTag: { color: palette.copperText, fontFamily: fontFamilyFor('sans', 700), borderWidth: 1.5, borderColor: palette.brand, overflow: 'hidden', paddingVertical: 3 },
  // The six sections in one card, two tiles per row with hairline dividers (TH4).
  grid: { backgroundColor: palette.card, flexDirection: 'row', flexWrap: 'wrap', overflow: 'hidden' },
  tile: { width: '50%', minHeight: 112 },
  tileHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  rowTitle: { fontSize: 14, color: palette.text2, flexShrink: 1 },
  rowValue: { fontSize: 18 },
  // ---- Light-theme refresh (useTheme().refresh) ----
  statInset: { backgroundColor: palette.fill },
  // Dark-theme refresh: the insets are the elevated charcoal on the plain card.
  statInsetDark: { backgroundColor: elevatedFill },
  statBigRefresh: { fontSize: 26 },
  gridRefresh: { flexDirection: 'row', flexWrap: 'wrap' },
  tileRefresh: { width: undefined, flexBasis: '45%', flexGrow: 1, backgroundColor: palette.card },
  feature: { backgroundColor: featureFill },
  rowTitleRefresh: { fontSize: 15, color: palette.text, flex: 1 },
  liftName: { fontSize: 16 },
  liftWeight: { fontSize: 24, fontFamily: fontFamilyFor('sans', 800), marginTop: 2 },
  rowValueRefresh: { fontSize: 20, fontFamily: fontFamilyFor('sans', 800) },
  onFeatureAccent: { color: orangeOnFeature },
  onFeatureText: { color: onFeature },
  onFeatureMuted: { color: onFeature2 },
});
