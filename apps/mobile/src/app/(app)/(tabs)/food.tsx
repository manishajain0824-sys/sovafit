import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { dailyTotals, kcalCard, localToday, mealGroups, shortDayLabel, type IsoDate, type MealGroup } from '@caltracker/shared';
import { DayStrip } from '@/components/food/day-strip';
import { font, foodText } from '@/components/food/food-type';
import { ChevronIcon } from '@/components/food/icons';
import { KcalCard } from '@/components/food/kcal-card';
import { AddMealRow } from '@/components/food/add-meal-row';
import { MealsCard } from '@/components/food/meals-card';
import { MessageCoachButton } from '@/components/food/message-coach';
import { FeedbackCard } from '@/components/food/feedback-card';
import { FreeDayActions, PlanDayCard, PlanHero, PlanSlotCard, slotChipLabel } from '@/components/food/plan-parts';
import { WeekPlanCard } from '@/components/food/week-plan';
import { Segmented } from '@/components/progress/parts';
import { ErrorText, OfflineTitle, Screen, TextButton, Toast } from '@/components/ui';
import { foodEmptyText, msUntilMidnight, oldestDay, pillDays, stepDay, type ShownMeal } from '@/lib/food-logic';
import { COACH_CHAT_HREF } from '@/lib/coach-nav';
import { HeaderIcons } from '@/components/today/header-icons';
import { dayCardLine, heroSlot, showDayCard } from '@/lib/meal-plan-logic';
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
  const { text, lift } = useTheme();
  const router = useRouter();
  const food = useFood();
  const [today, setToday] = useState(() => localToday());
  const [day, setDay] = useState(today);
  const [refreshing, setRefreshing] = useState(false);
  // N3: Day | Week, shown only while the coach's weekly plan applies to the selected week.
  const [view, setView] = useState<'day' | 'week'>('day');
  // Today's Food card opens this tab on today, whatever day was picked before (foodTodayHref: `at` changes per tap).
  const { at } = useLocalSearchParams<{ at?: string }>();
  useEffect(() => {
    if (!at) return;
    setDay(localToday());
    setView('day');
  }, [at]);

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
  const groups = useMemo(() => mealGroups<ShownMeal>(meals), [meals]);
  const strip = useMemo(() => pillDays(day, today, food?.mealDays ?? new Set<IsoDate>()), [day, today, food?.mealDays]);

  if (!food) return null;
  const status = food.statusOf(day);
  const dayTarget = food.dayTarget(day);
  const week = food.weekOf(day, today);
  const showWeek = week !== null && view === 'week';
  // N3 PR5: praise on a logged day that lands on target; the week card (praise, reassurance or a hint) in the Week view.
  const feedback = showWeek ? food.weekFeedback(week) : food.dayFeedback(day, meals.length > 0 ? totals.calories : null, dayTarget.targets?.calories ?? null);
  // The meals as one card; a meal with an open plan slot keeps its own plan card, so the card splits around it.
  // The next plain planned meal leads as a picture card; every other open meal keeps its own plan card.
  const hero = planView && !showWeek ? heroSlot(planView) : null;
  const mealBlocks = groups.reduce<MealBlock[]>((out, g) => {
    const slot = planView?.slots.find((x) => x.slot === g.type);
    if (slot?.open && slot === hero) return out;
    if (slot?.open) return [...out, { kind: 'slot', group: g, slot }];
    const chip = slot ? slotChipLabel(slot.state) : null;
    const last = out[out.length - 1];
    if (last?.kind === 'meals') {
      last.groups.push(g);
      last.chips[g.type] = chip;
      return out;
    }
    return [...out, { kind: 'meals', groups: [g], chips: { [g.type]: chip } }];
  }, []);
  const earlier = day > oldestDay(today) ? () => setDay(stepDay(day, -1, today)) : null;
  const later = day < today ? () => setDay(stepDay(day, 1, today)) : null;

  return (
    <Screen
      inTabs
      toast={<Toast message={food.goalNotice} onHide={() => food.setGoalNotice(null)} testID="food-goals-saved" />}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        // The meal plan reloads too, which also clears a stale plan error (PR 714 review).
        void Promise.all([food.loadDay(day), plan.reload()]).finally(() => setRefreshing(false));
      }}
    >
      <View style={[styles.titlePad, styles.titleRow]}>
        <View style={styles.titleBox}>
          <OfflineTitle offline={status === 'offline' || status === 'failed'}>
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
        onPick={setDay}
        onEarlier={earlier}
        onLater={later}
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
        <>
          {/* MJ 20 Dec: Your week opens from a row at the top of the Week view. */}
          <Pressable
            onPress={() => router.navigate('/your-week')}
            accessibilityRole="link"
            accessibilityLabel="Your week, how it went"
            testID="food-your-week"
            style={({ pressed }) => [styles.yourWeek, lift(), pressed && { opacity: pressedOpacity }]}
          >
            <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={palette.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
              <Path d="M4 20V10M10 20V4M16 20v-8M21 20H3" />
            </Svg>
            <View style={styles.yourWeekTitle}>
              <Text style={font(800, 16)}>Your week</Text>
              <Text style={[font(500, 13), foodText.muted]}>Meals on plan, macros and top foods</Text>
            </View>
            <ChevronIcon />
          </Pressable>
          <WeekPlanCard week={week} />
        </>
      ) : (
        <KcalCard card={kcalCard(totals, dayTarget.targets, day, today)} source={food.goalSource} kind={dayTarget.kind} highSource={dayTarget.highSource} eaten={totals.calories} kcalTarget={dayTarget.targets?.calories ?? null} dateLabel={shortDayLabel(day, today)} />
      )}
      {!showWeek ? <AddMealRow day={day} onGo={(r) => router.push(r)} /> : null}
      {feedback ? <FeedbackCard feedback={feedback} testID={showWeek ? 'food-feedback-week' : 'food-feedback-day'} /> : null}

      {planView && showDayCard(showWeek, hero) ? <PlanDayCard view={planView} line={dayCardLine(planView, today)} onOpen={() => router.push({ pathname: '/meal-plan', params: { day } })} /> : null}
      {planView?.plan.free && !showWeek ? (
        <FreeDayActions
          onFromPlan={() => router.push({ pathname: '/meal-plan/from-plan', params: { day } })}
          onFromRecipes={() => router.push('/recipes')}
          onType={() => router.push({ pathname: '/food/add', params: { day, start: 'manual' } })}
        />
      ) : null}
      {hero ? (
        <PlanHero
          slot={hero}
          media={plan.data?.media}
          busy={plan.busy}
          heading={day === today ? 'Next up' : shortDayLabel(day, today)}
          coachName={food.coachName}
          onLog={(item) => void plan.log(hero.slot, item.id)}
          onSwap={() => router.push({ pathname: '/meal-plan/swap', params: { day, slot: hero.slot } })}
          onElse={() => router.push({ pathname: '/food/add', params: { day, meal: hero.slot } })}
          onViewRecipe={(id) => router.push({ pathname: '/recipes/[id]', params: { id } })}
          onOpenPlan={() => router.push({ pathname: '/meal-plan', params: { day } })}
        />
      ) : null}
      {plan.error ? <ErrorText code="meal_plan_save_failed" testID="plan-error">{plan.error}</ErrorText> : null}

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
          {foodEmptyText(status, day === today)}
        </Text>
      ) : null}
      {meals.length === 0 && status === 'failed' ? (
        <TextButton title="Try again" testID="food-load-retry" onPress={() => void food.loadDay(day)} />
      ) : null}
      {mealBlocks.map((block) =>
        block.kind === 'slot' ? (
          <PlanSlotCard
            key={block.group.type}
            slot={block.slot}
            busy={plan.busy}
            book={plan.book}
            onLog={(item) => void plan.log(block.group.type, item.id)}
            onSwap={() => router.push({ pathname: '/meal-plan/swap', params: { day, slot: block.group.type } })}
            onPick={() => router.push({ pathname: '/meal-plan/pick', params: { day, slot: block.group.type } })}
            onUndo={() => void plan.undo(block.group.type)}
            onElse={() => router.push({ pathname: '/food/add', params: { day, meal: block.group.type } })}
          />
        ) : (
          <MealsCard
            key={block.groups[0]?.type}
            groups={block.groups}
            planChips={block.chips}
            onOpen={(m) => router.push({ pathname: '/food/meal', params: { id: m.id, day: m.eatenOn } })}
            onAdd={(type) => router.push({ pathname: '/food/add', params: { day, meal: type } })}
          />
        ),
      )}
      {/* No coach, no chat: nothing to message. */}
      {food.coachName !== null ? <MessageCoachButton onPress={() => router.push(COACH_CHAT_HREF)} /> : null}
    </Screen>
  );
}

type MealBlock =
  | { kind: 'slot'; group: MealGroup<ShownMeal>; slot: NonNullable<ReturnType<typeof useMealPlan>['view']>['slots'][number] }
  | { kind: 'meals'; groups: MealGroup<ShownMeal>[]; chips: Record<string, string | null> };

const styles = StyleSheet.create({
  yourWeek: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, padding: 14, borderRadius: radius.card, backgroundColor: palette.card },
  yourWeekTitle: { flex: 1 },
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
