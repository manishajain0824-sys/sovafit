import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { MEAL_TYPES, WEEK_METRICS, cycleWeekOf, localToday, mealShares, topFoods, weekRecap, type PlanSlotState, type WeekMetric } from '@caltracker/shared';
import { font, foodText } from '@/components/food/food-type';
import { CheckIcon, ReplacedIcon, ShuffleIcon } from '@/components/food/plan-parts';
import { Divider, Screen } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { FoodCallError } from '@/lib/food-items-api';
import { fetchEatenRows, fetchPlanData } from '@/lib/meal-plan-api';
import type { EatenRow, PlanData } from '@/lib/meal-plan-logic';
import { gridState, weekComparisons, weekDates, weekRangeLabel } from '@/lib/your-week-logic';
import { useFood } from '@/lib/use-food';
import { useSession } from '@/lib/session';
import { macroColor, mealShareFill, mealShareText, palette, radius, tileFill, trackFill, weekHeroEdge, weekSwitchTrack } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const LETTER = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const METRIC_LABEL: Record<WeekMetric, { short: string; spoken: string }> = {
  kcal: { short: 'kcal', spoken: 'Calories' },
  protein: { short: 'P', spoken: 'Protein' },
  carbs: { short: 'C', spoken: 'Carbs' },
  fat: { short: 'F', spoken: 'Fat' },
};
const num = (n: number) => n.toLocaleString('en-US');

/**
 * Your week (nutrition screen 5): how the week went against the plan, in positive words. The ring is the share of planned
 * meals logged on plan (a swapped meal counts), then the week grid, then Macros: kcal / P / C / F switches the By meal
 * bar and the top foods together. Read only; the plan and the maths come from the Food tab's own reads.
 */
export default function YourWeekScreen() {
  const router = useRouter();
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const food = useFood();
  const { lift } = useTheme();
  const today = localToday();
  const dates = useMemo(() => weekDates(today), [today]);
  const [data, setData] = useState<PlanData | null>(null);
  const [eaten, setEaten] = useState<EatenRow[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'offline' | 'failed'>('loading');
  const [metric, setMetric] = useState<WeekMetric>('kcal');

  const load = useCallback(async () => {
    if (!userId || !workspaceId) return;
    try {
      const [plan, rows] = await Promise.all([fetchPlanData(userId, workspaceId, today, dates[0], dates[6]), fetchEatenRows(userId, workspaceId, dates[0], dates[6])]);
      setData(plan);
      setEaten(rows);
      setStatus('ready');
    } catch (e) {
      setStatus(e instanceof FoodCallError && e.offline ? 'offline' : 'failed');
    }
  }, [userId, workspaceId, today, dates]);
  useFocusEffect(useCallback(() => void load(), [load]));
  useEffect(() => {
    setMetric('kcal');
  }, [userId]);

  const days = useMemo(() => (data ? weekComparisons(data, dates, today, eaten) : []), [data, dates, today, eaten]);
  const recapMeals = useMemo(() => eaten.map((m) => ({ name: m.name, eatenAt: m.eatenAt, eatenOn: m.eatenOn, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat })), [eaten]);
  const goals = useMemo(() => new Map(dates.map((d) => [d, food?.dayTarget(d).targets?.protein ?? null] as const)), [dates, food]);
  const recap = useMemo(() => weekRecap({ days, meals: recapMeals, proteinGoals: goals }), [days, recapMeals, goals]);
  const shares = useMemo(() => mealShares(recapMeals, metric), [recapMeals, metric]);
  const foods = useMemo(() => topFoods(recapMeals, metric, 3), [recapMeals, metric]);

  return (
    <Screen>
      <View style={styles.header}>
        {/* A tab screen: "back" would go to the first tab, so it goes to the Food tab it was opened from. */}
        <BackButton testID="your-week-back" accessibilityLabel="Back" onPress={() => router.navigate('/food')} />
        <Text style={[foodText.title, styles.flex]} accessibilityRole="header" testID="your-week-title">
          Your week
        </Text>
      </View>

      {!data ? (
        <Text style={[font(500, 15), foodText.muted]} testID="your-week-empty">
          {status === 'loading' ? 'Loading…' : status === 'offline' ? 'No signal. Check your connection and try again.' : status === 'failed' ? "Couldn't load your week. Please try again." : 'No meal plan this week. Your coach sets it up.'}
        </Text>
      ) : (
        <>
          <Text style={[font(500, 14), foodText.muted]} testID="your-week-sub">
            {weekRangeLabel(dates)} · {data.assignment.name}, week {cycleWeekOf(data.assignment.startsOn, today, data.assignment.cycleWeeks)}
          </Text>

          <View style={[styles.card, lift(), styles.heroCard]} testID="your-week-hero">
            <View style={styles.heroTop}>
              <Ring pct={recap.onPlanPct} />
              <View style={styles.flex}>
                <Text style={foodText.overline}>On plan this week</Text>
                <Text style={styles.big} testID="your-week-onplan">
                  {recap.onPlan} of {recap.planned} meals
                </Text>
                <Text style={[font(500, 14), foodText.muted]}>logged on plan</Text>
                <Text style={[font(500, 12), foodText.muted]}>A swapped meal counts as on plan. Free days are left out of the total.</Text>
              </View>
            </View>
            <View style={styles.stats}>
              <Divider edge="top" thickness={StyleSheet.hairlineWidth} />
              <Stat value={`${recap.proteinDays} ${recap.proteinDays === 1 ? 'day' : 'days'}`} label="protein goal reached" />
              <Stat value={`${recap.loggedDays} ${recap.loggedDays === 1 ? 'day' : 'days'}`} label="with meals logged" divider />
              <Stat value={recap.avgKcal === null ? '–' : num(recap.avgKcal)} label="kcal a day, average" divider />
            </View>
          </View>

          <View style={[styles.card, styles.pad, lift()]} testID="your-week-grid">
            <View style={styles.gridRow}>
              <View style={styles.slotName} />
              {LETTER.map((l, i) => (
                <Text key={i} style={[font(800, 12), foodText.muted, styles.cell]}>
                  {l}
                </Text>
              ))}
            </View>
            {MEAL_TYPES.map((slot) => (
              <View key={slot} style={styles.gridRow}>
                <Text style={[font(500, 12), foodText.muted, styles.slotName]} numberOfLines={1}>
                  {slot}
                </Text>
                {dates.map((d, i) => {
                  const s = days[i]?.slots.find((x) => x.slot === slot)?.state ?? 'free';
                  return <Mark key={d} state={gridState(s, d, today)} />;
                })}
              </View>
            ))}
            <View style={styles.legend}>
              <Key mark={<Mark state="as_planned" small />} label="As planned" />
              <Key mark={<Mark state="swapped" small />} label="Swapped in plan" />
              <Key mark={<Mark state="other" small />} label="Something else" />
              <Key mark={<Mark state="not_logged" small />} label="Not logged" />
              <Key mark={<Mark state="free" small />} label="Free day" />
            </View>
          </View>

          <View style={[styles.card, styles.pad, lift()]} testID="your-week-macros">
            <Text style={styles.cardTitle}>Macros</Text>
            <View style={styles.seg} accessibilityRole="tablist">
              {WEEK_METRICS.map((m) => (
                <Pressable
                  key={m}
                  onPress={() => setMetric(m)}
                  accessibilityRole="tab"
                  accessibilityLabel={METRIC_LABEL[m].spoken}
                  accessibilityState={{ selected: metric === m }}
                  testID={`your-week-metric-${m}`}
                  style={[styles.segItem, metric === m && styles.segOn]}
                >
                  <Text style={[font(metric === m ? 800 : 700, 14), metric === m ? null : foodText.muted]}>{METRIC_LABEL[m].short}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={font(800, 14)}>By meal</Text>
            <View style={styles.stack} accessibilityLabel={shares.map((s) => `${s.slot} ${s.pct} percent`).join(', ')} accessible>
              {shares.map((s, i) =>
                s.pct > 0 ? (
                  <View key={s.slot} style={[styles.stackItem, { flex: s.pct, backgroundColor: mealShareFill[i] }]}>
                    <Text style={[styles.stackText, { color: mealShareText[i] }]} numberOfLines={1}>
                      {s.pct}%
                    </Text>
                  </View>
                ) : null,
              )}
            </View>
            <View style={styles.legend}>
              {shares.map((s, i) => (
                <Key key={s.slot} mark={<View style={[styles.swatch, { backgroundColor: mealShareFill[i] }]} />} label={s.slot} />
              ))}
            </View>
            <View style={styles.topHead}>
              <Divider edge="top" thickness={StyleSheet.hairlineWidth} />
              <Text style={[font(800, 14), styles.flex]}>Top foods</Text>
              {WEEK_METRICS.map((m) => (
                <Text key={m} accessibilityLabel={METRIC_LABEL[m].spoken} style={[font(800, 12), styles.col, { color: m === 'protein' ? macroColor.protein : m === 'carbs' ? macroColor.carbs : m === 'fat' ? macroColor.fat : palette.text2 }]}>
                  {METRIC_LABEL[m].short}
                </Text>
              ))}
            </View>
            {foods.length === 0 ? (
              <Text style={[font(500, 14), foodText.muted]}>Meals you log this week show up here.</Text>
            ) : (
              foods.map((f) => (
                <View key={f.name} style={styles.topRow} testID="your-week-food">
                  <Text style={[font(500, 14), styles.flex]} numberOfLines={1}>
                    {f.name}
                  </Text>
                  <Text style={[font(800, 14), styles.col]}>{num(f.kcal)}</Text>
                  <Text style={[font(500, 14), foodText.muted, styles.col]}>{f.protein} g</Text>
                  <Text style={[font(500, 14), foodText.muted, styles.col]}>{f.carbs} g</Text>
                  <Text style={[font(500, 14), foodText.muted, styles.col]}>{f.fat} g</Text>
                </View>
              ))
            )}
            <Text style={[font(500, 12), foodText.muted]}>P is protein, C is carbs, F is fat. Tap one: the bar and the list both switch to it.</Text>
          </View>
        </>
      )}
    </Screen>
  );
}

function Ring({ pct }: { pct: number }) {
  const size = 76;
  const stroke = 7;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size }} accessible accessibilityRole="progressbar" accessibilityLabel={`${pct} percent of planned meals logged on plan`}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={trackFill} strokeWidth={stroke} fill="none" />
        {pct > 0 ? <Circle cx={size / 2} cy={size / 2} r={r} stroke={palette.primary} strokeWidth={stroke} strokeLinecap="round" fill="none" strokeDasharray={`${(circ * pct) / 100} ${circ}`} rotation={-90} origin={`${size / 2}, ${size / 2}`} /> : null}
      </Svg>
      <View style={styles.ringLabel}>
        <Text style={font(800, 17)}>{pct}%</Text>
      </View>
    </View>
  );
}

function Stat({ value, label, divider }: { value: string; label: string; divider?: boolean }) {
  return (
    <View style={styles.stat}>
      {divider ? <Divider edge="left" thickness={StyleSheet.hairlineWidth} /> : null}
      <Text style={styles.statValue}>{value}</Text>
      <Text style={[font(500, 12), foodText.muted, styles.centre]}>{label}</Text>
    </View>
  );
}

/** The "not logged" mark (mockup #none icon): a 15 pt circle, stroke 2.6 in a 24 box, 3.2 on / 3.2 off, round caps. */
function NotLoggedIcon() {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx={12} cy={12} r={7} fill="none" stroke={palette.text2} strokeWidth={2.6} strokeDasharray="3.2 3.2" strokeLinecap="round" />
    </Svg>
  );
}

function Key({ mark, label }: { mark: ReactNode; label: string }) {
  return (
    <View style={styles.key}>
      {mark}
      <Text style={[font(500, 12), foodText.muted]}>{label}</Text>
    </View>
  );
}

/** One grid cell: green tick (as planned), Replace (swapped in plan), Shuffle (something else), dotted outline (not logged), dash (free). */
function Mark({ state, small }: { state: PlanSlotState | 'upcoming'; small?: boolean }) {
  const box = small ? styles.markSmall : styles.cellBox;
  const label = state === 'as_planned' ? 'As planned' : state === 'swapped' ? 'Swapped in plan' : state === 'other' ? 'Something else' : state === 'not_logged' ? 'Not logged' : state === 'upcoming' ? 'Coming up' : 'Free day';
  const inner =
    state === 'as_planned' ? <CheckIcon size={small ? 13 : 15} /> : state === 'swapped' ? <ReplacedIcon size={small ? 15 : 17} /> : state === 'other' ? <ShuffleIcon size={small ? 15 : 17} /> : state === 'free' || state === 'upcoming' ? <Text style={[font(700, 13), foodText.muted]}>–</Text> : state === 'not_logged' ? <NotLoggedIcon /> : null;
  const fill = state === 'as_planned' ? { backgroundColor: palette.successBg } : state === 'swapped' || state === 'other' ? { backgroundColor: palette.fill, borderWidth: 1, borderColor: palette.line } : null;
  return (
    <View style={[box, fill]} accessible accessibilityLabel={label}>
      {inner}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  centre: { textAlign: 'center' },
  heroCard: { borderWidth: 1, borderColor: weekHeroEdge },
  card: { borderRadius: radius.card, backgroundColor: tileFill, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.line, overflow: 'hidden' },
  pad: { padding: 14, gap: 10 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16 },
  big: { fontFamily: foodText.title.fontFamily, fontSize: 28, lineHeight: 32, color: palette.text },
  ringLabel: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row' },
  stat: { flex: 1, paddingVertical: 12, paddingHorizontal: 8, alignItems: 'center', gap: 2 },
  statValue: { fontFamily: foodText.title.fontFamily, fontSize: 21, lineHeight: 24, color: palette.text },
  gridRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  slotName: { width: 64 },
  cell: { flex: 1, textAlign: 'center' },
  cellBox: { flex: 1, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  markSmall: { width: 22, height: 22, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, columnGap: 12 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 12, height: 12, borderRadius: 4 },
  cardTitle: { ...font(800, 16), lineHeight: 20, color: palette.text },
  seg: { flexDirection: 'row', backgroundColor: weekSwitchTrack, borderRadius: 999, padding: 4, gap: 4, borderWidth: 1, borderColor: palette.line },
  segItem: { flex: 1, minHeight: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: palette.card, borderWidth: 1.5, borderColor: palette.text },
  stack: { flexDirection: 'row', height: 22, borderRadius: 11, overflow: 'hidden', gap: 2 },
  stackItem: { alignItems: 'center', justifyContent: 'center' },
  stackText: { ...font(800, 11) },
  topHead: { flexDirection: 'row', alignItems: 'center', paddingTop: 10 },
  topRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  col: { width: 54, textAlign: 'right' },
});
