import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { addDays, dailyTotals, dayStrip, kcalCard, localToday, mealGroups, shortDayLabel, type IsoDate } from '@caltracker/shared';
import { DayStrip } from '@/components/food/day-strip';
import { font, foodText } from '@/components/food/food-type';
import { KcalCard } from '@/components/food/kcal-card';
import { MealGroupCard } from '@/components/food/meal-group-card';
import { MessageCoachButton } from '@/components/food/message-coach';
import { RecipesLink } from '@/components/food/recipes-link';
import { FeedbackCard } from '@/components/food/feedback-card';
import { PlanDayCard, PlanSlotCard, slotChipLabel } from '@/components/food/plan-parts';
import { WeekPlanCard } from '@/components/food/week-plan';
import { Segmented } from '@/components/progress/parts';
import { OfflineTitle, Screen, TextButton, Toast } from '@/components/ui';
import { mealPhotoUrls } from '@/lib/food-api';
import { MAX_WEEKS_BACK, msUntilMidnight } from '@/lib/food-logic';
import { COACH_CHAT_HREF } from '@/lib/coach-nav';
import { HeaderIcons } from '@/components/today/header-icons';
import { dayCardLine } from '@/lib/meal-plan-logic';
import { useFood } from '@/lib/use-food';
import { useMealPlan } from '@/lib/use-meal-plan';
import { palette, pressedOpacity, radius, space, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';


/**
 * Food: a 7-day strip, the day's kcal card against the coach's targets, + Add meal (the Add a meal sheet: search,
 * recent meals in one tap, a photo, a new meal), the Recipes row (with the "N new" line) and the
 * day's meals. Works with no signal: meals are queued on the phone and saved when back online.
 */
export default function FoodScreen() {
  const { text } = useTheme();
  const router = useRouter();
  const food = useFood();
  const [today, setToday] = useState(() => localToday());
  const [day, setDay] = useState(today);
  const [weeksBack, setWeeksBack] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  // N3: Day | Week, shown only while the coach's weekly plan applies to the selected week.
  const [view, setView] = useState<'day' | 'week'>('day');

  // N4: the coach's meal plan for the selected day (null view: no plan covers it).
  const plan = useMealPlan(day);
  const planView = plan.view;
  const loadDay = food?.loadDay;
  // The coach's saved meals for Add a meal search: the saved list shows at once, a fresh one loads on each visit.
  const loadCoachMeals = food?.loadCoachMeals;
  useFocusEffect(
    useCallback(() => {
      void loadCoachMeals?.();
    }, [loadCoachMeals]),
  );
  // Today moves on at midnight, on coming back to the app and on returning to the tab; a person looking at today
  // follows it to the new day, one looking at an earlier day stays there.
  const todayRef = useRef(today);
  useEffect(() => {
    todayRef.current = today;
  }, [today]);
  const rollOver = useCallback(() => {
    const now = localToday();
    const prev = todayRef.current;
    if (now === prev) return;
    todayRef.current = now;
    setToday(now);
    setDay((d) => (d === prev ? now : d));
  }, []);
  useFocusEffect(rollOver);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state === 'active' && rollOver());
    return () => sub.remove();
  }, [rollOver]);
  useEffect(() => {
    const t = setTimeout(rollOver, msUntilMidnight());
    return () => clearTimeout(t);
  }, [today, rollOver]);
  useFocusEffect(
    useCallback(() => {
      void loadDay?.(day);
    }, [loadDay, day]),
  );

  const meals = useMemo(() => food?.mealsOn(day) ?? [], [food, day]);
  const totals = useMemo(() => dailyTotals(meals.map((m) => m.macros)), [meals]);
  const groups = useMemo(() => mealGroups(meals), [meals]);
  const strip = useMemo(() => dayStrip(today, food?.mealDays ?? new Set<IsoDate>(), weeksBack), [today, food?.mealDays, weeksBack]);

  // Links for the stored photos not yet linked.
  const missing = meals.flatMap((m) => (m.photo && !m.localPhoto && !urls[m.photo.thumbPath] ? [m.photo.thumbPath] : []));
  const missingKey = missing.join('|');
  useEffect(() => {
    if (!missingKey) return;
    let alive = true;
    void mealPhotoUrls(missingKey.split('|')).then((u) => alive && setUrls((prev) => ({ ...prev, ...u })));
    return () => {
      alive = false;
    };
  }, [missingKey]);

  if (!food) return null;
  const status = food.statusOf(day);
  const dayTarget = food.dayTarget(day);
  const week = food.weekOf(day, today);
  const showWeek = week !== null && view === 'week';
  // N3 PR5: praise on a logged day that lands on target; the week card (praise, reassurance or a hint) in the Week view.
  const feedback = showWeek ? food.weekFeedback(week) : food.dayFeedback(day, meals.length > 0 ? totals.calories : null, dayTarget.targets?.calories ?? null);
  const first = strip[0]?.day ?? today;
  const last = strip[strip.length - 1]?.day ?? today;
  const weekTitle = weeksBack === 0 ? 'Last 7 days' : `${shortDayLabel(first, today)} – ${shortDayLabel(last, today)}`;

  function pageWeek(by: 1 | -1) {
    const next = Math.min(MAX_WEEKS_BACK, Math.max(0, weeksBack + by));
    setWeeksBack(next);
    // Show the newest day of the week paged to.
    setDay(addDays(today, -7 * next));
  }

  return (
    <Screen
      inTabs
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void food.loadDay(day).finally(() => setRefreshing(false));
      }}
    >
      <View style={[styles.titlePad, styles.titleRow]}>
        <View style={styles.titleBox}>
          <OfflineTitle offline={status === 'offline'}>
            <Text style={foodText.title} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
              Food
            </Text>
          </OfflineTitle>
        </View>
        <View style={styles.titleActions}>
          {/* The active goal, which the client may change (their coach is told). */}
          {food.targets ? (
            <Pressable
              onPress={() => router.push('/food/goals')}
              accessibilityRole="button"
              accessibilityLabel="My goals"
              testID="food-my-goals"
              ph-label="food_my_goals"
              hitSlop={6}
              style={({ pressed }) => [styles.goals, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[font(800, 15), styles.goalsLabel]}>Goals</Text>
            </Pressable>
          ) : null}
          <HeaderIcons idPrefix="food" />
        </View>
      </View>

      <DayStrip
        days={strip}
        selected={day}
        title={weekTitle}
        onPick={setDay}
        onOlder={() => pageWeek(1)}
        onNewer={weeksBack > 0 ? () => pageWeek(-1) : null}
        canGoOlder={weeksBack < MAX_WEEKS_BACK}
      />

      {week ? (
        <Segmented
          options={[
            { key: 'day', label: 'Day' },
            { key: 'week', label: 'Week' },
          ]}
          value={view}
          onChange={setView}
          label="Day or week"
          testIDPrefix="food-view"
        />
      ) : null}

      {showWeek ? (
        <WeekPlanCard week={week} />
      ) : (
        <KcalCard card={kcalCard(totals, dayTarget.targets, day, today)} source={food.goalSource} kind={dayTarget.kind} highSource={dayTarget.highSource} eaten={totals.calories} kcalTarget={dayTarget.targets?.calories ?? null} dateLabel={shortDayLabel(day, today)} />
      )}
      {feedback ? <FeedbackCard feedback={feedback} testID={showWeek ? 'food-feedback-week' : 'food-feedback-day'} /> : null}
      <Toast message={food.goalNotice} onHide={() => food.setGoalNotice(null)} testID="food-goals-saved" />

      {planView && !showWeek ? <PlanDayCard view={planView} line={dayCardLine(planView, today)} onOpen={() => router.push({ pathname: '/meal-plan', params: { day } })} /> : null}
      <Toast message={plan.error} onHide={plan.clearError} testID="plan-error" />

      <RecipesLink />

      {food.failed.map((op) => (
        <View key={op.opId} style={styles.failedBox} testID="food-failed">
          <Text style={text('body')}>
            {op.kind === 'save' ? `${op.meal.name ?? 'A meal'} didn’t save.` : 'A meal couldn’t be deleted.'} {op.error ?? ''}
          </Text>
          <View style={styles.actions}>
            <TextButton title="Retry" testID="food-retry" onPress={() => food.retry(op.opId)} />
            <TextButton title="Discard" testID="food-discard" onPress={() => food.discard(op.opId)} />
          </View>
        </View>
      ))}

      {meals.length === 0 ? (
        <Text style={[text('body'), styles.titlePad]} testID="food-empty">
          {status === 'loading' ? 'Loading…' : day === today ? 'No meals yet today.' : 'No meals logged this day.'}
        </Text>
      ) : null}
      {groups.map((g) => {
        const slot = planView?.slots.find((s) => s.slot === g.type);
        if (slot?.open) {
          return (
            <PlanSlotCard
              key={g.type}
              slot={slot}
              busy={plan.busy}
              book={plan.book}
              onLog={(item) => void plan.log(g.type, item.id)}
              onSwap={() => router.push({ pathname: '/meal-plan/swap', params: { day, slot: g.type } })}
              onPick={() => router.push({ pathname: '/meal-plan/pick', params: { day, slot: g.type } })}
              onUndo={() => void plan.undo(g.type)}
              onElse={() => router.push({ pathname: '/food/add', params: { day, meal: g.type } })}
            />
          );
        }
        return (
          <MealGroupCard
            key={g.type}
            group={g}
            urls={urls}
            planChip={slot ? slotChipLabel(slot.state) : null}
            onOpen={(m) => router.push({ pathname: '/food/meal', params: { id: m.id, day: m.eatenOn } })}
            onAdd={() => router.push({ pathname: '/food/add', params: { day, meal: g.type } })}
          />
        );
      })}
      {/* No coach, no chat: nothing to message. */}
      {food.coachName !== null ? <MessageCoachButton onPress={() => router.push(COACH_CHAT_HREF)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  titlePad: { paddingHorizontal: 4 },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  // At the largest Dynamic Type the title keeps its full width (never clips); Goals + the icons wrap below it, right-aligned.
  titleBox: { flexGrow: 1, flexShrink: 0 },
  titleActions: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginLeft: 'auto' },
  flex: { flex: 1 },
  // A clear button, not a link: the client's way into their goals (design review, PR #289).
  goals: { minHeight: 44, paddingHorizontal: space[4], borderRadius: radius.pill, borderWidth: 1.5, borderColor: palette.line, justifyContent: 'center' },
  goalsLabel: { color: palette.ink },
  // Add meal is the screen's one copper button (TH4, UI rules §2.1).
  add: { minHeight: 52, borderRadius: radius.pill, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  onPrimary: { color: palette.onPrimary },
  failedBox: { gap: space[2], padding: space[3], borderRadius: radius.input, backgroundColor: palette.errorBg },
  actions: { flexDirection: 'row', gap: space[4] },
});
