import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MEAL_PLAN_TEXT, addDays, cycleWeekOf, fitChip, fitCheck, localToday, shortDayLabel, startOfWeek, type IsoDate } from '@caltracker/shared';
import { FitChipView } from '@/components/food/plan-parts';
import { font, foodText } from '@/components/food/food-type';
import { MessageCoachButton } from '@/components/food/message-coach';
import { Screen, Toast } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { COACH_CHAT_HREF } from '@/lib/coach-nav';
import { dayOf, itemLine, type MobilePlanItem } from '@/lib/meal-plan-logic';
import { useMealPlan } from '@/lib/use-meal-plan';
import { useFood } from '@/lib/use-food';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const LETTER = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * My meal plan (mockup 7): the plan's name and dates, a Monday-Sunday strip, the selected day's meals (read only: the
 * coach sets the plan) and "Planned for the day" with a chip against that day's target. Changes go through the coach.
 */
export default function MyMealPlanScreen() {
  const router = useRouter();
  const { lift } = useTheme();
  const params = useLocalSearchParams<{ day?: string }>();
  const today = localToday();
  const [day, setDay] = useState<IsoDate>(/^\d{4}-\d{2}-\d{2}$/.test(params.day ?? '') ? (params.day as IsoDate) : today);
  const plan = useMealPlan(day);
  const food = useFood();
  const [hint, setHint] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const { data } = plan;
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(day), i)), [day]);
  const dayPlan = useMemo(() => (data ? dayOf(data, day) : null), [data, day]);
  const planned = plan.view?.planned ?? null;
  // The chip compares the day's planned kcal with that day's own target (N3); no target, no chip.
  const target = food?.dayTarget(day).targets?.calories ?? null;
  const chip = planned && target ? fitChip(fitCheck(planned.kcal, target)) : null;

  return (
    <Screen
      toast={<Toast message={hint} onHide={() => setHint(null)} testID="meal-plan-hint" />}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void plan.reload().finally(() => setRefreshing(false));
      }}
    >
      <View style={styles.header}>
        <BackButton testID="meal-plan-back" accessibilityLabel="Back" fallback="/food" />
        <View style={styles.flex}>
          <Text style={[font(700, 13), foodText.muted]}>Set by your coach</Text>
          <Text style={foodText.title} accessibilityRole="header" testID="meal-plan-title">
            My meal plan
          </Text>
        </View>
      </View>

      {!data ? (
        <Text style={[font(500, 15), foodText.muted]} testID="meal-plan-empty">
          {plan.status === 'loading' ? 'Loading…' : plan.status === 'offline' ? 'No signal. Check your connection and try again.' : plan.status === 'failed' ? "Couldn't load your meal plan. Please try again." : 'Your coach has not set a meal plan for this day.'}
        </Text>
      ) : (
        <>
          <View style={[styles.card, lift()]}>
            <View style={styles.row}>
              <Text style={[font(800, 16), styles.flex]} testID="meal-plan-name">
                {data.assignment.name}
              </Text>
              <View style={styles.chip}>
                <Text style={[font(800, 12), foodText.muted]}>
                  Week {cycleWeekOf(data.assignment.startsOn, day, data.assignment.cycleWeeks)} of {data.assignment.cycleWeeks}
                </Text>
              </View>
            </View>
            <Text style={[font(500, 13), foodText.muted]}>
              {shortDayLabel(data.assignment.startsOn, today)} to {shortDayLabel(data.assignment.endsOn, today)}
            </Text>
            <View style={styles.strip}>
              {week.map((d, i) => {
                const p = dayOf(data, d);
                const on = d === day;
                return (
                  <Pressable
                    key={d}
                    onPress={() => setDay(d)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${shortDayLabel(d, today)}${p.inPlan && p.free ? ', free day' : ''}`}
                    testID={`meal-plan-day-${d}`}
                    style={({ pressed }) => [styles.dd, on && styles.ddOn, pressed && { opacity: pressedOpacity }]}
                  >
                    <Text style={[font(700, 12), on ? styles.onPrimary : foodText.muted]}>{LETTER[i]}</Text>
                    <Text style={[font(800, 15), on && styles.onPrimary]}>{Number(d.slice(8))}</Text>
                    {p.inPlan && p.free ? <Text style={[font(700, 10), on ? styles.onPrimary : foodText.muted]}>Free</Text> : null}
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Pressable
            onPress={() => router.push('/food/week')}
            accessibilityRole="link"
            accessibilityLabel="Your week"
            testID="meal-plan-your-week"
            style={({ pressed }) => [styles.card, styles.row, lift(), pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[font(800, 16), styles.flex]}>Your week</Text>
            <Text style={[font(500, 13), foodText.muted]}>How it went ›</Text>
          </Pressable>

          <View style={[styles.card, lift()]} testID="meal-plan-day">
            <View style={styles.row}>
              <Text style={[font(800, 18), styles.flex]} accessibilityRole="header">
                {shortDayLabel(day, today)}
              </Text>
              {day === today ? <Text style={[font(500, 13), foodText.muted]}>today</Text> : null}
            </View>
            {!dayPlan?.inPlan ? (
              <Text style={[font(500, 14), foodText.muted]}>This day is outside your plan.</Text>
            ) : dayPlan.free ? (
              <Text style={[font(500, 14), foodText.muted]} testID="meal-plan-free">
                {MEAL_PLAN_TEXT.freeDay}. Nothing planned. Log anything you like.
              </Text>
            ) : (
              dayPlan.slots.map((s) =>
                s.items.length === 0 ? null : (
                  <View key={s.slot}><View style={styles.rule} /><View style={styles.slotRow} testID={`meal-plan-slot-${s.slot.toLowerCase()}`}>
                    <Text style={[font(800, 12), foodText.muted, styles.slotLabel]}>{s.slot}</Text>
                    <View style={styles.flex}>
                      {(s.items as MobilePlanItem[]).map((i, n) => (
                        <View key={i.id}>
                          {n > 0 ? <Text style={[font(700, 12), foodText.muted]}>{i.altGroup != null ? 'or' : 'and'}</Text> : null}
                          <Text style={font(700, 15)}>{i.kind === 'pick' ? 'Pick from your recipe book' : i.name}</Text>
                          <Text style={[font(500, 13), foodText.muted]}>{itemLine(i)}</Text>
                        </View>
                      ))}
                    </View>
                  </View></View>
                ),
              )
            )}
            {planned ? (
              <><View style={styles.rule} /><View style={styles.total}>
                <Text style={font(700, 14)}>Planned for the day</Text>
                <View style={styles.row}>
                  <Text style={font(800, 16)} testID="meal-plan-total">
                    {Math.round(planned.kcal).toLocaleString('en-US')} kcal
                  </Text>
                  {chip ? <FitChipView chip={chip} onHint={setHint} testID="meal-plan-total-chip" /> : null}
                </View>
              </View></>
            ) : null}
          </View>

          <View style={[styles.card, lift()]}>
            <Text style={[font(500, 13), foodText.muted]} testID="meal-plan-readonly">
              {MEAL_PLAN_TEXT.readOnly}
            </Text>
            <MessageCoachButton onPress={() => router.push(COACH_CHAT_HREF)} />
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { gap: 8, padding: 14, borderRadius: radius.card, backgroundColor: palette.card },
  chip: { paddingHorizontal: 10, minHeight: 24, borderRadius: 99, justifyContent: 'center', backgroundColor: palette.fill },
  strip: { flexDirection: 'row', gap: 4, marginTop: 6 },
  dd: { flex: 1, minHeight: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 1 },
  ddOn: { backgroundColor: palette.primary },
  onPrimary: { color: palette.onPrimary },
  slotRow: { flexDirection: 'row', gap: 10, paddingVertical: 6 },
  slotLabel: { width: 74, textTransform: 'uppercase' },
  total: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: palette.line },
});
