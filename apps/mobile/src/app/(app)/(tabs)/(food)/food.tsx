import { randomUUID } from 'expo-crypto';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { addDays, dailyTotals, dayStrip, formatPlainDay, formatPlainLongWeekday, heroLogLabel, kcalCard, localToday, mealGroups, stripTitle, weeksBackOf, type IsoDate, type MealPlanSlot } from '@caltracker/shared';
import { DayStrip } from '@/components/food/day-strip';
import { font, foodText } from '@/components/food/food-type';
import { ChevronIcon } from '@/components/food/icons';
import { KcalCard, kcalShapeColor } from '@/components/food/kcal-card';
import { AddMealRow } from '@/components/food/add-meal-row';
import { MealsCard } from '@/components/food/meals-card';
import { MoreNutrients, MoreNutrientsShape } from '@/components/food/more-nutrients';
import { MessageCoachButton } from '@/components/food/message-coach';
import { FeedbackCard } from '@/components/food/feedback-card';
import { FoodNotesPrompt } from '@/components/food/food-note-parts';
import { goalSourceOn, stretchTag } from '@/lib/week-plan-logic';
import { useFoodNotesSent } from '@/lib/food-notes-api';
import { showFoodNotesPrompt } from '@/lib/food-notes-screen';
import { useSession } from '@/lib/session';
import { FreeDayActions, PlanHero } from '@/components/food/plan-parts';
import { PlanList, PlanListSkeleton, PlanSlotSheet } from '@/components/food/plan-list';
import { WeekPlanCard } from '@/components/food/week-plan';
import { DayWeekSwitch } from '@/components/food/day-week';
import { UndoToast } from '@/components/food/undo-toast';
import { ErrorText, OfflineTitle, Screen, TextButton, Toast } from '@/components/ui';
import { tapHaptic } from '@/lib/log-notifications';
import { sendFoodAdd } from '@/lib/add-food-flow';
import { addedMessage, failedMessage, leaveFailedLine, lineTicket, onFoodLine, takeFoodLine, type FoodAddedLine, type FoodFailedLine } from '@/lib/food-added-line';
import { FoodCallError, addFoodToMeal, deleteMealItem, fetchMealRefs, findItemIdByKey, isMealGone } from '@/lib/food-items-api';
import { undoQuickAddSafely } from '@/lib/food-search-flow';
import { kcalCardWait, nutrientsRoom } from '@/lib/kcal-card-wait';
import { foodEmptyText, MAX_WEEKS_BACK, mealsOutsidePlan, msUntilMidnight, nutrientsOfMeals, type ShownMeal } from '@/lib/food-logic';
import { COACH_CHAT_HREF } from '@/lib/coach-nav';
import { foodDayReset } from '@/lib/food-day-reset';
import { HeaderIcons } from '@/components/today/header-icons';
import { heroSlot } from '@/lib/meal-plan-logic';
import { useFood } from '@/lib/use-food';
import { useMealPlan } from '@/lib/use-meal-plan';
import { contentMaxWidth, palette, pressedOpacity, radius, space, tileFill, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';


/**
 * Food (nutrition mockup v17, screen 1): the week strip with Day | Week, the compact kcal card with the add row inside,
 * the Next up card, then one "Today's plan" list (a row per planned meal). Below it, unchanged: the feedback card, meals
 * logged outside the plan, the "didn't save" box and Message coach. No plan: the kcal card and the day's meals, as before.
 * Works with no signal: meals are queued on the phone and saved when back online.
 */
/** A small target (the Goals pill's icon). */
function GoalsIcon() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx={12} cy={12} r={9} stroke={palette.copperText} strokeWidth={2.2} />
      <Circle cx={12} cy={12} r={4.5} stroke={palette.copperText} strokeWidth={2.2} />
      <Circle cx={12} cy={12} r={1} fill={palette.copperText} />
    </Svg>
  );
}

export default function FoodScreen() {
  const { text, lift, scheme } = useTheme();
  const router = useRouter();
  // On the narrowest phones (an iPhone SE) the Goals pill is just its icon, so the row stays one line.
  const iconOnly = useWindowDimensions().width < 360;
  const food = useFood();
  // Food notes card (MJ, 20 Dec, Q1): under Today's plan until the client has sent notes; checked again on focus.
  const { session, workspace } = useSession();
  const notesSent = useFoodNotesSent(session?.user.id ?? null, workspace?.workspaceId ?? null);
  const [today, setToday] = useState(() => localToday());
  const [day, setDay] = useState(today);
  const [refreshing, setRefreshing] = useState(false);
  // N3: Day | Week, shown only while the coach's weekly plan applies to the selected week.
  const [view, setView] = useState<'day' | 'week'>('day');
  // The planned meal whose actions sheet is open (a row of Today's plan was tapped).
  const [sheetSlot, setSheetSlot] = useState<MealPlanSlot | null>(null);
  // Today's Food card opens this tab on today, whatever day was picked before (foodTodayHref: `at` changes per tap).
  const { at } = useLocalSearchParams<{ at?: string }>();
  useEffect(() => {
    if (!at) return;
    foodDayReset.dayPicked();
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
  // Back to today, Day view: the Today icon or 30 minutes away (food-day-reset.ts; MJ, 24 Dec: no Today button).
  const showToday = useCallback(() => {
    setDay(localToday());
    setView('day');
  }, []);
  const pickDay = (d: IsoDate) => {
    foodDayReset.dayPicked();
    setDay(d);
  };
  useFocusEffect(
    useCallback(() => {
      rollOver();
      if (foodDayReset.opened()) showToday();
    }, [rollOver, showToday]),
  );
  const visible = useIsFocused();
  // The slot's sheet as it is on screen (set below), not the slot that was asked for.
  const sheetOpen = useRef(false);
  // The "more" menu of Next up counts as an open sheet too.
  const menuOpen = useRef(false);
  const onMenuOpen = useCallback((open: boolean) => {
    menuOpen.current = open;
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') rollOver();
      if (foodDayReset.appState(state, Date.now(), { visible, sheetOpen: sheetOpen.current || menuOpen.current })) showToday();
    });
    return () => sub.remove();
  }, [rollOver, showToday, visible]);
  useEffect(() => {
    const t = setTimeout(rollOver, msUntilMidnight());
    return () => clearTimeout(t);
  }, [today, rollOver]);
  useFocusEffect(
    useCallback(() => {
      void loadDay?.(day);
    }, [loadDay, day]),
  );

  // "Added Oat Bar to Lunch." + Undo after an add on the food screen (MJ, 24 Dec); gone when Food is left.
  const [added, setAdded] = useState<(FoodAddedLine & { id: number; message: string }) | null>(null);
  const addedId = useRef(0);
  const dayRef = useRef(day);
  dayRef.current = day;
  const planReload = useRef(plan.reload);
  planReload.current = plan.reload;
  const [undoError, setUndoError] = useState<string | null>(null);
  // "Couldn't add Oat Bar." + Try again: an add that failed after its food screen was closed. It stays until Try again,
  // or leaving Food; a line that comes meanwhile waits. `shown` = the failed line on screen now (null once Food is left).
  const [failed, setFailed] = useState<(FoodFailedLine & { id: number; trying: boolean }) | null>(null);
  const shown = useRef<FoodFailedLine | null>(null);
  const trying = useRef(new Set<string>()); // by add key: one try at a time for each food
  const showAdded = useCallback((line: FoodAddedLine) => {
    addedId.current += 1;
    shown.current = null;
    setFailed(null);
    setAdded({ ...line, id: addedId.current, message: addedMessage(line, dayRef.current, localToday()) });
  }, []);
  const showFailed = useCallback((line: FoodFailedLine) => {
    addedId.current += 1;
    shown.current = line;
    setAdded(null);
    setFailed({ ...line, id: addedId.current, trying: false });
  }, []);
  const userId = session?.user.id ?? null;
  const showNext = useCallback(() => {
    if (shown.current) return;
    for (let line = takeFoodLine(); line; line = takeFoodLine()) {
      if (!('failed' in line)) return showAdded(line);
      if (line.userId === userId) return showFailed(line);
    }
  }, [showAdded, showFailed, userId]);
  useFocusEffect(
    useCallback(() => {
      showNext();
      const stop = onFoodLine(showNext);
      return () => {
        stop();
        shown.current = null;
        setAdded(null);
        setFailed(null);
        setUndoError(null);
      };
    }, [showNext]),
  );
  /** The same add again: its key, meal, day and amount, whatever day Food shows now. */
  async function tryAgain(line: FoodFailedLine) {
    const { failed: add, workspaceId } = line;
    if (trying.current.has(add.item.key)) return;
    trying.current.add(add.item.key);
    setFailed((f) => f && { ...f, trying: true });
    const ticket = lineTicket();
    try {
      const mealId = await sendFoodAdd(
        { workspaceId, mealRefs: (d) => fetchMealRefs(line.userId, workspaceId, d), add: addFoodToMeal, isTransient: (e) => e instanceof FoodCallError && e.offline, isGone: isMealGone, newId: randomUUID },
        add,
      );
      tapHaptic();
      void loadDay?.(add.day);
      void planReload.current();
      if (shown.current !== line) return;
      showAdded({ food: add.food, mealId, key: add.item.key, meal: add.meal, day: add.day });
      showNext(); // another failure waiting comes before this one's Undo line
    } catch {
      // Said again; when Food was left meanwhile it waits its turn, so it is never lost.
      if (shown.current === line) showFailed(line);
      else leaveFailedLine(line, ticket, true);
    } finally {
      trying.current.delete(add.item.key);
    }
  }
  async function undoAdded(line: FoodAddedLine) {
    setAdded(null);
    const r = await undoQuickAddSafely({ findItemId: findItemIdByKey, remove: deleteMealItem, tidy: async (id) => food?.tidyMeal(id) }, line.mealId, line.key, line.meal);
    // Read again either way, so the day and its plan slot show what is really there.
    void loadDay?.(line.day);
    void planReload.current(); // the day shown now: it may have changed since the tap
    if (!r.ok) setUndoError(r.text);
  }

  const meals = useMemo(() => food?.mealsOn(day) ?? [], [food, day]);
  const totals = useMemo(() => dailyTotals(meals.map((m) => m.macros)), [meals]);
  const nutrients = useMemo(() => nutrientsOfMeals(meals), [meals]);
  const groups = useMemo(() => mealGroups<ShownMeal>(meals), [meals]);
  // The strip pages whole weeks and always shows the picked day (page 12 holds the oldest day, 84 days back).
  const weeksBack = Math.min(weeksBackOf(day, today), MAX_WEEKS_BACK);
  const strip = useMemo(() => dayStrip(today, food?.mealDays ?? new Set<IsoDate>(), weeksBack), [today, food?.mealDays, weeksBack]);

  if (!food) return null;
  const status = food.statusOf(day);
  const dayTarget = food.dayTarget(day);
  const week = food.weekOf(day, today);
  const showWeek = week !== null && view === 'week';
  // N3 PR5: praise on a logged day that lands on target; the week card (praise, reassurance or a hint) in the Week view.
  const feedback = showWeek ? food.weekFeedback(week) : food.dayFeedback(day, meals.length > 0 ? totals.calories : null, dayTarget.targets?.calories ?? null);
  const hero = planView && !showWeek ? heroSlot(planView) : null;
  // Today's plan lists every planned meal; the meals card below keeps only meals logged outside the plan.
  const showList = !!planView && !planView.plan.free && !showWeek && planView.slots.some((x) => x.items.length > 0);
  const planned = new Set(showList ? planView.slots.filter((x) => x.items.length > 0).map((x) => x.slot) : []);
  const otherGroups = showList ? mealsOutsidePlan(groups, planView.slots, planned) : groups;
  const sheet = (sheetSlot && planView?.slots.find((x) => x.slot === sheetSlot && x.open)) || null;
  sheetOpen.current = sheet !== null;
  const closeSheet = () => setSheetSlot(null);
  const go = (to: Parameters<typeof router.push>[0]) => {
    closeSheet();
    router.push(to);
  };
  const dayName = day === today ? 'Next up' : formatPlainLongWeekday(day);
  const logLabel = heroLogLabel(day, today);
  // Loading (mockup rule): grey rows in the list's shape, never "Loading…" or the meals card flashing before the plan.
  // The calorie card: grey shapes until the day (and, for an empty day, the targets) are read; see kcalCardWait.
  const cardWait = kcalCardWait({ dayStatus: status, mealCount: meals.length, hasTargets: dayTarget.targets !== null, targets: food.targetsRead });
  const loading = !showWeek && ((plan.status === 'loading' && !plan.data) || (status === 'loading' && meals.length === 0 && !showList));
  const earlier = weeksBack < MAX_WEEKS_BACK - 1 ? () => pickDay(addDays(day, -7)) : null;
  const later = weeksBack > 0 ? () => { const n = addDays(day, 7); pickDay(n > today ? today : n); } : null;

  return (
    <Screen
      inTabs
      toast={
        <>
          <Toast message={added || failed ? null : food.goalNotice} onHide={() => food.setGoalNotice(null)} testID="food-goals-saved" />
          <View style={styles.undoLine} pointerEvents="box-none">
            {failed ? (
              <UndoToast
                key="failed"
                id={failed.id}
                message={failedMessage(failed.failed, day, today)}
                action="Try again"
                stays
                busyText={failed.trying ? 'Adding…' : null}
                onUndo={() => shown.current && void tryAgain(shown.current)}
                onHide={() => setFailed(null)}
                testID="food-add-failed"
                undoTestID="food-add-retry"
              />
            ) : (
              <UndoToast key="added" id={added?.id ?? 0} message={added?.message ?? null} onUndo={() => added && void undoAdded(added)} onHide={() => setAdded(null)} />
            )}
          </View>
        </>
      }
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        // The meal plan reloads too, which also clears a stale plan error (PR 714 review).
        void Promise.all([food.loadDay(day), plan.reload()]).finally(() => setRefreshing(false));
      }}
    >
      {/* The first screen (mockup v18 S1-7): kcal card, Next up with Log this and the start of Today's plan fit without
          scrolling, so this block keeps the mockup's 14 pt gaps; the unchanged cards below keep the screen's spacing. */}
      <View style={styles.top}>
      <View style={[styles.titlePad, styles.titleRow]}>
        <View style={styles.titleBox}>
          <OfflineTitle offline={food.offlineOn(day)}>
            <Text style={foodText.title} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>
              Food
            </Text>
          </OfflineTitle>
        </View>
        <View style={styles.titleActions}>
          <HeaderIcons idPrefix="food" />
        </View>
      </View>

      <DayStrip
        title={stripTitle(strip, weeksBack)}
        days={strip}
        selected={day}
        onPick={pickDay}
        onEarlier={earlier}
        onLater={later}
        goals={
          food.targets ? (
            <Pressable
              onPress={() => router.push('/food/goals')}
              accessibilityRole="button"
              accessibilityLabel="My goals"
              testID="food-my-goals"
              ph-label="food_my_goals"
              hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
              style={({ pressed }) => [styles.goals, iconOnly && styles.goalsIcon, pressed && { opacity: pressedOpacity }]}
            >
              <GoalsIcon />
              {iconOnly ? null : (
                <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={[font(800, 13), styles.goalsLabel]}>
                  Goals
                </Text>
              )}
            </Pressable>
          ) : null
        }
        right={week ? <DayWeekSwitch value={view} onChange={setView} /> : null}
      />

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
        <KcalCard card={kcalCard(totals, dayTarget.targets, day, today)} source={goalSourceOn(dayTarget, food.goalSource)} kind={dayTarget.kind} tag={stretchTag(dayTarget.stretch)} eaten={totals.calories} kcalTarget={dayTarget.targets?.calories ?? null} loading={cardWait.loading} noTargetsLine={cardWait.noTargetsLine}>
          {/* Folded again on another day. Planned meals count here too. */}
          {nutrientsRoom(cardWait.loading, food.mealDays.has(day)) ? (
            <MoreNutrientsShape style={styles.nutrients} color={kcalShapeColor(scheme)} testID="food-nutrients-loading" />
          ) : (
            <MoreNutrients key={day} sum={nutrients} of="meals" testID="food-nutrients-day" style={styles.nutrients} />
          )}
          <AddMealRow day={day} onGo={(r) => router.push(r)} />
        </KcalCard>
      )}

      {planView?.plan.free && !showWeek ? (
        <FreeDayCard>
          <FreeDayActions
            onFromPlan={() => router.push({ pathname: '/meal-plan/from-plan', params: { day } })}
            onFromRecipes={() => router.push({ pathname: '/recipes', params: { day } })}
            onType={() => router.push({ pathname: '/food/add', params: { day, start: 'manual' } })}
          />
        </FreeDayCard>
      ) : null}
      {hero ? (
        <PlanHero
          slot={hero}
          media={plan.data?.media}
          busy={plan.busy}
          heading={dayName}
          logLabel={logLabel}
          onLog={(item) => void plan.log(hero.slot, item.id)}
          onSwap={() => go({ pathname: '/meal-plan/swap', params: { day, slot: hero.slot } })}
          onUndo={() => void plan.undo(hero.slot)}
          onElse={() => go({ pathname: '/food/add', params: { day, meal: hero.slot } })}
          onViewRecipe={(id) => go({ pathname: '/recipes/[id]', params: { id } })}
          onMenuOpen={onMenuOpen}
        />
      ) : null}
      {showList && planView ? (
        <PlanList
          view={planView}
          today={today}
          media={plan.data?.media}
          next={hero}
          onOpenPlan={() => router.push({ pathname: '/meal-plan', params: { day } })}
          onOpenSlot={(x) => setSheetSlot(x.slot)}
          onOpenMeal={(id, on) => router.push({ pathname: '/food/meal', params: { id, day: on } })}
        />
      ) : null}
      {loading ? <PlanListSkeleton /> : null}
      {showFoodNotesPrompt({ sent: notesSent, weekView: showWeek, loading }) ? (
        <FoodNotesPrompt coachName={food.coachName} onPress={() => router.push('/food/notes')} />
      ) : null}
      </View>
      {plan.error ? <ErrorText code="meal_plan_save_failed" testID="plan-error">{plan.error}</ErrorText> : null}
      {undoError ? <ErrorText code="meal_item_failed" testID="food-undo-error">{undoError}</ErrorText> : null}
      {feedback ? <FeedbackCard feedback={feedback} testID={showWeek ? 'food-feedback-week' : 'food-feedback-day'} /> : null}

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

      {/* With Today's plan showing, the list already says nothing is eaten; the line stays for loading and errors. */}
      {meals.length === 0 && !loading && (!showList || status === 'failed') ? (
        <Text style={[text('body'), styles.titlePad]} testID="food-empty">
          {foodEmptyText(status, day === today)}
        </Text>
      ) : null}
      {meals.length === 0 && status === 'failed' ? (
        <TextButton title="Try again" testID="food-load-retry" onPress={() => void food.loadDay(day)} />
      ) : null}
      {otherGroups.length > 0 && !loading ? (
        <MealsCard
          groups={otherGroups}
          planChips={{}}
          onOpen={(m) => router.push({ pathname: '/food/meal', params: { id: m.id, day: m.eatenOn } })}
          onAdd={(type) => router.push({ pathname: '/food/add', params: { day, meal: type } })}
        />
      ) : null}
      {/* No coach, no chat: nothing to message. */}
      {food.coachName !== null ? <MessageCoachButton hidden={added !== null || failed !== null} onPress={() => router.push(COACH_CHAT_HREF)} /> : null}
      <PlanSlotSheet
        slot={sheet}
        heading={formatPlainDay(day)}
        logLabel={logLabel}
        media={plan.data?.media}
        busy={plan.busy}
        book={plan.book}
        onClose={closeSheet}
        onLog={(x, item) => {
          closeSheet();
          void plan.log(x.slot, item.id);
        }}
        onSwap={(x) => go({ pathname: '/meal-plan/swap', params: { day, slot: x.slot } })}
        onPick={(x) => go({ pathname: '/meal-plan/pick', params: { day, slot: x.slot } })}
        onUndo={(x) => void plan.undo(x.slot)}
        onElse={(x) => go({ pathname: '/food/add', params: { day, meal: x.slot } })}
        onViewRecipe={(id) => go({ pathname: '/recipes/[id]', params: { id } })}
      />
    </Screen>
  );
}

/** A free day (mockup board m1-other): one short card with three ways to log. */
function FreeDayCard({ children }: { children: React.ReactNode }) {
  const { lift } = useTheme();
  return (
    <View style={[styles.freeCard, lift()]} testID="plan-free-day">
      <Text style={font(800, 15)} accessibilityRole="header">
        Free day
      </Text>
      <Text style={[font(500, 13), foodText.muted]}>Nothing planned. Pick a meal you know, or log anything.</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { gap: space[3.5] },
  undoLine: { width: '100%', maxWidth: contentMaxWidth },
  yourWeek: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, padding: 14, borderRadius: radius.card, backgroundColor: palette.card },
  yourWeekTitle: { flex: 1 },
  // Close under the line above it, as drawn (the card's own gap is 10).
  nutrients: { marginTop: -10 },
  titlePad: { paddingHorizontal: 4 },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  // At the largest Dynamic Type the title keeps its full width (never clips); Goals + the icons wrap below it, right-aligned.
  titleBox: { flexGrow: 1, flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: space[3] },
  titleActions: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginLeft: 'auto' },
  flex: { flex: 1 },
  // A clear button, not a link: the client's way into their goals (design review, PR #289).
  goals: { minHeight: 32, paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1.5, borderColor: palette.copperText, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  goalsIcon: { width: 32, paddingHorizontal: 0 },
  goalsLabel: { color: palette.copperText },
  // Add meal is the screen's one copper button (TH4, UI rules §2.1).
  add: { minHeight: 52, borderRadius: radius.pill, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  onPrimary: { color: palette.onPrimary },
  failedBox: { gap: space[2], padding: space[3], borderRadius: radius.input, backgroundColor: palette.errorBg },
  freeCard: { gap: space[2], padding: space[3], borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.line, backgroundColor: tileFill },
  actions: { flexDirection: 'row', gap: space[4] },
});
