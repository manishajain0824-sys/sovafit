import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MY_PLAN_TEXT, addDays, cycleWeekOf, fitChip, fitCheck, localToday, longDayLabel, planMadeForLine, planRunsLine, plannedDayLine, startOfWeek, type IsoDate } from '@caltracker/shared';
import { FitChipView } from '@/components/food/plan-parts';
import { font, foodText } from '@/components/food/food-type';
import { ChangeCard, FitsPill, FreeDayButtons, MealGrid, MealPictureCard, MealSheet, MyPlanSkeleton, PlanDayStrip } from '@/components/food/my-plan-parts';
import { useOneColumn } from '@/components/food/plan-photo';
import { ShoppingListButton } from '@/components/food/shopping-list-button';
import { Screen, Toast } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { COACH_CHAT_HREF } from '@/lib/coach-nav';
import { foodDayReset } from '@/lib/food-day-reset';
import { dayOf } from '@/lib/meal-plan-logic';
import { mealCards, type MealCard } from '@/lib/my-meal-plan-cards';
import { useMealPlan } from '@/lib/use-meal-plan';
import { useFood } from '@/lib/use-food';
import { palette, radius, tileFill } from '@/theme/theme';

/**
 * My meal plan (nutrition mockup v19, screen 2): back, title and the round Shopping list button; the coach, plan name and
 * "Week 2 of 4 · made for you by Coach Maya"; a plain day strip; the day heading with its planned kcal · protein and
 * "Fits your target"; the day's meals as picture cards two per row (tap: the Log this / Swap / View recipe / Log other
 * sheet); and the one-row "Want a change?" card. The bottom tab bar stays (the Food tab's own stack).
 */
export default function MyMealPlanScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ day?: string }>();
  const today = localToday();
  const [day, setDay] = useState<IsoDate>(/^\d{4}-\d{2}-\d{2}$/.test(params.day ?? '') ? (params.day as IsoDate) : today);
  const plan = useMealPlan(day);
  const food = useFood();
  const oneColumn = useOneColumn();
  const [hint, setHint] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<MealCard | null>(null);
  // The sheet keeps Food's picked day, like every open sheet (food-day-reset.ts).
  const sheetOpen = open !== null;
  useEffect(() => {
    foodDayReset.planSheetOpen(sheetOpen);
    return () => foodDayReset.planSheetOpen(false);
  }, [sheetOpen]);
  const { data, view } = plan;
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(day), i)), [day]);
  const cards = useMemo(() => (view && data ? mealCards(view, data.media) : []), [view, data]);
  const planned = view?.planned ?? null;
  // The chip compares the day's planned kcal with that day's own target (N3); no target, no chip.
  const target = food?.dayTarget(day).targets?.calories ?? null;
  const chip = planned && target ? fitChip(fitCheck(planned.kcal, target)) : null;
  const coachName = food?.coachName ?? null;
  const dayPlan = view?.plan ?? null;
  const goSwap = (slot: string) => router.push({ pathname: '/meal-plan/swap', params: { day, slot } });
  const freeActions = (
    <FreeDayButtons
      onFromPlan={() => router.push({ pathname: '/meal-plan/from-plan', params: { day } })}
      onFromRecipes={() => router.push({ pathname: '/recipes', params: { day } })}
      onType={() => router.push({ pathname: '/food/add', params: { day, start: 'manual' } })}
    />
  );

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
        <Text style={[foodText.title, styles.flex]} accessibilityRole="header" testID="meal-plan-title" numberOfLines={2}>
          My meal plan
        </Text>
        <ShoppingListButton />
      </View>

      {!data ? (
        plan.status === 'loading' ? (
          <MyPlanSkeleton />
        ) : (
          <Text style={[font(500, 15), foodText.muted]} testID="meal-plan-empty">
            {plan.status === 'offline' ? 'No signal. Check your connection and try again.' : plan.status === 'failed' ? "Couldn't load your meal plan. Pull down to try again." : 'Your coach has not set a meal plan for this day.'}
          </Text>
        )
      ) : (
        <>
          {plan.status === 'offline' ? (
            <Text style={[font(700, 13), foodText.muted]} testID="meal-plan-offline">
              No signal. Showing your plan as last loaded.
            </Text>
          ) : null}
          <View style={styles.coachRow}>
            <View style={styles.avatar} {...{ accessibilityElementsHidden: true, importantForAccessibility: 'no' as const }}>
              <Text style={font(800, 16)}>{(coachName?.trim()[0] ?? 'C').toUpperCase()}</Text>
            </View>
            <View style={styles.flex}>
              <Text style={font(800, 16)} testID="meal-plan-name">
                {data.assignment.name}
              </Text>
              <Text style={[font(500, 13), foodText.muted]} testID="meal-plan-week">
                {planMadeForLine(cycleWeekOf(data.assignment.startsOn, day, data.assignment.cycleWeeks), data.assignment.cycleWeeks, coachName)}
              </Text>
            </View>
          </View>

          <PlanDayStrip week={week} day={day} today={today} onPick={setDay} freeOf={(d) => { const p = dayOf(data, d); return p.inPlan && p.free; }} />

          {!dayPlan?.inPlan || dayPlan.free ? (
            <View style={styles.freeCard} testID={dayPlan?.inPlan ? 'meal-plan-free' : 'meal-plan-outside'}>
              <Text style={font(800, 17)} accessibilityRole="header">
                {dayPlan?.inPlan ? `${longDayLabel(day)} · Free day` : longDayLabel(day)}
              </Text>
              <Text style={[font(500, 14), foodText.muted]}>{dayPlan?.inPlan ? MY_PLAN_TEXT.freeDay : planRunsLine(data.assignment.startsOn, data.assignment.endsOn)}</Text>
              {freeActions}
            </View>
          ) : (
            <>
              <View style={styles.dayHead} testID="meal-plan-day">
                <View style={styles.flex}>
                  <Text style={font(800, 18)} accessibilityRole="header">
                    {longDayLabel(day)}
                  </Text>
                  {planned ? (
                    <Text style={[font(500, 13), foodText.muted]} testID="meal-plan-total">
                      {plannedDayLine(planned)}
                    </Text>
                  ) : null}
                </View>
                {chip ? chip.icon === 'tick' ? <FitsPill label={chip.label} /> : <FitChipView chip={chip} onHint={setHint} testID="meal-plan-total-chip" /> : null}
              </View>
              <MealGrid oneColumn={oneColumn}>
                {cards.map((c) => (
                  <MealPictureCard
                    key={c.slot}
                    card={c}
                    busy={plan.busy !== null}
                    onOpen={() => {
                      const eaten = c.view.meals[0];
                      if (c.logged && eaten) router.push({ pathname: '/food/meal', params: { id: eaten.id, day: eaten.eatenOn } });
                      else if (c.pick) router.push({ pathname: '/meal-plan/pick', params: { day, slot: c.slot } });
                      else {
                        plan.clearError();
                        setOpen(c);
                      }
                    }}
                    onSwap={() => goSwap(c.slot)}
                    onUndo={() => void plan.undo(c.slot)}
                    onPick={() => router.push({ pathname: '/meal-plan/pick', params: { day, slot: c.slot } })}
                  />
                ))}
              </MealGrid>
              {plan.error && open === null ? (
                <Text style={[font(700, 13), styles.error]} testID="meal-plan-error">
                  {plan.error}
                </Text>
              ) : null}
              <Text style={[font(500, 13), foodText.muted, styles.center]}>{MY_PLAN_TEXT.hint}</Text>
            </>
          )}

          <ChangeCard onMessage={() => router.push(COACH_CHAT_HREF)} />
        </>
      )}

      <MealSheet
        card={open}
        day={day}
        busy={plan.busy}
        error={plan.error}
        onClose={() => setOpen(null)}
        onLog={(item) => {
          if (!open) return;
          void plan.log(open.slot, open.view.logItemId && !open.view.several ? open.view.logItemId : item.id).then((ok) => {
            if (ok) {
              setOpen(null);
              setHint('Logged');
            }
          });
        }}
        onSwap={() => {
          const slot = open?.slot;
          setOpen(null);
          if (slot) goSwap(slot);
        }}
        onRecipe={(id) => {
          setOpen(null);
          router.push({ pathname: '/recipes/[id]', params: { id } });
        }}
        onOther={() => {
          const slot = open?.slot;
          setOpen(null);
          router.push({ pathname: '/food/add', params: { day, ...(slot ? { meal: slot } : {}) } });
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  coachRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: palette.line, backgroundColor: palette.fill },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  freeCard: { gap: 10, padding: 16, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.line, backgroundColor: tileFill },
  center: { textAlign: 'center' },
  error: { color: palette.error },
});
