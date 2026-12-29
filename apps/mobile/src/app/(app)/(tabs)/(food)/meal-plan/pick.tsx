import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { NO_RECIPE_FILTERS, activeFilterCount, localToday, shortDayLabel, type MealPlanSlot, type RecipeFilters } from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { SearchIcon } from '@/components/food/icons';
import { RecipeFilterBar } from '@/components/food/recipe-filters';
import { CheckIcon, MacroChips } from '@/components/food/plan-parts';
import { Button, ErrorText, Screen } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { fetchRecipeBook } from '@/lib/meal-plan-api';
import { beginPicks, setPicks, usePicks } from '@/lib/meal-plan-picks';
import { filterBook, pickItems, scaled, searchBook, setServings, stepServings, togglePick, type BookRecipe, type MobilePlanItem } from '@/lib/meal-plan-logic';
import { useMealPlan } from '@/lib/use-meal-plan';
import { withPressed } from '@/theme/pressed';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * Pick your meals (mockup 8): one tab per meal the coach left to you, the plan's macros for that meal, search of your
 * recipe book, Pick with a servings stepper, then Review your picks. Nothing is saved until Confirm on the next screen.
 */
export default function PickMealsScreen() {
  const router = useRouter();
  const { lift } = useTheme();
  const params = useLocalSearchParams<{ day?: string; slot?: string }>();
  const day = (params.day ?? localToday());
  const plan = useMealPlan(day);
  const picks = usePicks();
  const [book, setBook] = useState<BookRecipe[] | null>(null);
  const [bookError, setBookError] = useState(false);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<RecipeFilters>(NO_RECIPE_FILTERS);
  const [tab, setTab] = useState<MealPlanSlot | null>((params.slot as MealPlanSlot | undefined) ?? null);
  useEffect(() => beginPicks(day), [day]);
  // Picks saved earlier for this day start the list (once), so changing them does not begin from nothing.
  const seeded = useRef(false);
  const saved = plan.data?.choices.filter((c) => c.kind === 'pick' && c.day === day);
  useEffect(() => {
    if (seeded.current || !saved) return;
    seeded.current = true;
    if (saved.length > 0) setPicks(Object.fromEntries(saved.map((c) => [c.planItemId, c.picks])));
  }, [saved]);

  const items = useMemo(() => (plan.view ? pickItems(plan.view.plan) : []), [plan.view]);
  const item: MobilePlanItem | undefined = items.find((i) => i.slot === tab) ?? items[0];
  const assignmentId = plan.data?.assignment.id;
  useEffect(() => {
    if (!assignmentId) return;
    let alive = true;
    void fetchRecipeBook(assignmentId).then(
      (b) => alive && setBook(b),
      () => alive && setBookError(true),
    );
    return () => {
      alive = false;
    };
  }, [assignmentId]);

  const shown = useMemo(() => (book ? searchBook(filterBook(book, filters), query) : []), [book, filters, query]);
  const matches = (f: RecipeFilters) => (book ? searchBook(filterBook(book, f), query).length : 0);
  const total = items.reduce((n, i) => n + (picks[i.id]?.length ?? 0), 0);
  const mine = item ? (picks[item.id] ?? []) : [];

  return (
    <Screen
      footer={
        <Button
          title={`Review your picks${total > 0 ? ` · ${items.filter((i) => (picks[i.id]?.length ?? 0) > 0).length} of ${items.length}` : ''}`}
          testID="pick-review"
          disabled={total === 0}
          onPress={() => router.push({ pathname: '/meal-plan/review', params: { day } })}
        />
      }
    >
      <View style={styles.header}>
        <BackButton testID="pick-back" accessibilityLabel="Back" fallback="/food" />
        <View style={styles.flex}>
          <Text style={[font(700, 13), foodText.muted]}>{`${shortDayLabel(day, plan.today)}${plan.data ? ` · ${plan.data.assignment.name}` : ''}`}</Text>
          <Text style={foodText.title} accessibilityRole="header" testID="pick-title">
            Pick your meals
          </Text>
        </View>
      </View>

      {items.length === 0 ? (
        <Text style={[font(500, 15), foodText.muted]} testID="pick-empty">
          {plan.status === 'loading' ? 'Loading…' : 'Nothing to pick for this day.'}
        </Text>
      ) : (
        <>
          <View style={styles.tabs}>
            {items.map((i) => {
              const done = (picks[i.id]?.length ?? 0) > 0;
              const on = i.id === item?.id;
              return (
                <Pressable
                  key={i.id}
                  onPress={() => setTab(i.slot)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${i.slot}${done ? ', picked' : ''}`}
                  testID={`pick-tab-${i.slot.toLowerCase()}`}
                  style={[styles.tab, on && styles.tabOn]}
                >
                  {done ? <CheckIcon size={13} color={on ? palette.onPrimary : palette.successText} /> : null}
                  <Text style={[font(800, 14), on && styles.onPrimary]}>{i.slot}</Text>
                </Pressable>
              );
            })}
          </View>

          {item ? (
            <View style={[styles.card, lift()]} testID="pick-budget">
              <Text style={[font(800, 12), foodText.muted, styles.up]}>{item.slot} in your plan</Text>
              <MacroChips m={item} />
            </View>
          ) : null}

          <RecipeFilterBar filters={filters} onChange={setFilters} matches={matches} testIDPrefix="pick-filter" meal={item?.slot}>
            <View style={styles.search}>
              <SearchIcon />
              <FoodInput value={query} onChangeText={setQuery} placeholder="Search your recipe book" accessibilityLabel="Search your recipe book" testID="pick-search" autoCorrect={false} returnKeyType="search" wrapStyle={styles.flex} style={[font(500, 16), styles.input]} />
            </View>
          </RecipeFilterBar>

          {bookError ? (
            <ErrorText testID="pick-error" code="food_list_failed">
              Couldn't load your recipe book. Please try again.
            </ErrorText>
          ) : null}
          {book && shown.length === 0 ? (
            <Text style={[font(500, 15), foodText.muted]} testID="pick-none">
              {query.trim() || activeFilterCount(filters) > 0 ? 'No recipes match that search.' : 'Your recipe book is empty. Ask your coach.'}
            </Text>
          ) : null}
          <View style={[styles.card, lift()]}>
            {shown.map((r) => {
              const p = mine.find((x) => x.recipeId === r.recipeId);
              const m = scaled(r, p?.servings ?? 1);
              return (
                <View key={r.recipeId}><View style={styles.rule} /><View style={styles.book} testID={`pick-recipe-${r.recipeId}`}>
                  <View style={styles.flex}>
                    <Text style={font(800, 15)}>{r.name}</Text>
                    <MacroChips m={m} />
                    {p && item ? (
                      <View style={styles.step}>
                        <Pressable onPress={() => setPicks(setServings(picks, item.id, r.recipeId, stepServings(p.servings, -1)))} accessibilityRole="button" accessibilityLabel={`Fewer servings of ${r.name}`} testID={`pick-less-${r.recipeId}`} hitSlop={6} style={withPressed(styles.stepBtn)}>
                          <Text style={font(800, 18)}>–</Text>
                        </Pressable>
                        <Text style={font(800, 14)} testID={`pick-servings-${r.recipeId}`}>
                          {p.servings} {p.servings === 1 ? 'serving' : 'servings'}
                        </Text>
                        <Pressable onPress={() => setPicks(setServings(picks, item.id, r.recipeId, stepServings(p.servings, 1)))} accessibilityRole="button" accessibilityLabel={`More servings of ${r.name}`} testID={`pick-more-${r.recipeId}`} hitSlop={6} style={withPressed(styles.stepBtn)}>
                          <Text style={font(800, 18)}>+</Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                  <Pressable
                    onPress={() => item && setPicks(togglePick(picks, item.id, r.recipeId))}
                    accessibilityRole="button"
                    accessibilityLabel={p ? `Remove ${r.name}` : `Pick ${r.name}`}
                    accessibilityState={{ selected: !!p }}
                    testID={`pick-toggle-${r.recipeId}`}
                    style={({ pressed }) => [styles.pill, p && styles.pillOn, pressed && { opacity: pressedOpacity }]}
                  >
                    <Text style={[font(800, 13), p && styles.onPrimary]}>{p ? 'Picked' : 'Pick'}</Text>
                  </Pressable>
                </View>
                </View>
              );
            })}
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tab: { minHeight: 44, paddingHorizontal: 14, borderRadius: 99, borderWidth: 1.5, borderColor: palette.line, flexDirection: 'row', alignItems: 'center', gap: 5, justifyContent: 'center' },
  tabOn: { backgroundColor: palette.primary, borderColor: palette.primary },
  onPrimary: { color: palette.onPrimary },
  card: { gap: 8, padding: 14, borderRadius: radius.card, backgroundColor: palette.card },
  up: { textTransform: 'uppercase', letterSpacing: 0.6 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line },
  input: { minHeight: 44 },
  book: { flexDirection: 'row', alignItems: 'center', gap: 10 , paddingVertical: 8 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: palette.line },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  stepBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  pill: { minHeight: 44, paddingHorizontal: 16, borderRadius: 99, borderWidth: 1.5, borderColor: palette.line, justifyContent: 'center' },
  pillOn: { backgroundColor: palette.primary, borderColor: palette.primary },
});
