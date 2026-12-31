import { useLocalSearchParams } from 'expo-router';
import { titleFit } from '@/lib/large-text';
import { useLargeText } from '@/lib/use-large-text';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { usePushOnce } from '@/lib/use-push-once';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type ColorValue } from 'react-native';
import { RecipeFilterBar } from '@/components/food/recipe-filters';
import { MealRecipeRow, RecipeRow } from '@/components/food/recipe-row';
import { RecipeTabIcon } from '@/components/food/recipe-tab-icons';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { ShoppingListButton } from '@/components/food/shopping-list-button';
import { SearchIcon } from '@/components/food/icons';
import { Segmented } from '@/components/progress/parts';
import { Button, ErrorText, Screen } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { NO_RECIPE_FILTERS, activeFilterCount, coachTabList, filterRecipes, type ClientEntry, type CoachMeal, type RecipeFilters } from '@caltracker/shared';
import { coachMealPhotoUrls } from '@/lib/coach-meals-api';
import { recipePhotoUrls } from '@/lib/recipes-api';
import { RECIPE_TABS, newSharesLine, recipesEmptyText, recipesForTab, searchRecipes, type RecipeItem, type RecipeTab } from '@/lib/recipes-logic';
import { useFood } from '@/lib/use-food';
import { useRecipes } from '@/lib/use-recipes';
import { useSession } from '@/lib/session';
import { useShoppingCount } from '@/lib/use-shopping-count';
import { palette, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const TABS = RECIPE_TABS.map((t) => ({ ...t, icon: (color: ColorValue) => <RecipeTabIcon tab={t.key} color={color} /> }));

/**
 * Food > Recipes (mockup 6): "From coach", "Mine" and "Favourites", search, a line when new recipes were shared
 * (the bell says the same), and one card per recipe with a star. Stars live on this phone. "From coach" also holds
 * the coach's quick recipes (Meals), which open their own page.
 */
export default function RecipesScreen() {
  const large = useLargeText();
  const push = usePushOnce();
  // The day the person was viewing on the Food tab; a recipe logged from here saves to it (the detail screen checks it).
  const { day } = useLocalSearchParams<{ day?: string }>();
  const { lift } = useTheme();
  const { session } = useSession();
  const me = session?.user.id ?? null;
  const { recipes, mealSharedAt, favourites, seenAt, status, reload, toggleStar } = useRecipes();
  const food = useFood();
  const loadMeals = food?.loadCoachMeals;
  useFocusEffect(
    useCallback(() => {
      void loadMeals?.();
    }, [loadMeals]),
  );
  const meals = useMemo(() => food?.coachMeals ?? [], [food?.coachMeals]);
  const shoppingCount = useShoppingCount();
  const [tab, setTab] = useState<RecipeTab>('coach');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<RecipeFilters>(NO_RECIPE_FILTERS);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);

  const tabList = useMemo(() => recipesForTab(recipes, tab, favourites, me), [recipes, tab, favourites, me]);
  const list = useCallback(
    (f: RecipeFilters): ClientEntry<RecipeItem, CoachMeal>[] =>
      tab === 'coach'
        ? coachTabList(tabList, meals, mealSharedAt, { query, filters: f })
        : searchRecipes(filterRecipes(tabList, f), query).map((item) => ({ kind: 'recipe', item, sharedAt: item.sharedAt })),
    [tab, tabList, meals, mealSharedAt, query],
  );
  const matches = (f: RecipeFilters) => list(f).length;
  const emptyText = recipesEmptyText(tab, status, query.trim() !== '' || activeFilterCount(filters) > 0);
  const shown = useMemo(() => list(filters), [list, filters]);
  const fresh = useMemo(() => {
    const times = [...recipes.map((r) => r.sharedAt), ...meals.map((m) => mealSharedAt[m.id] ?? null)];
    return times.filter((t) => t !== null && (seenAt === null || t > seenAt)).length;
  }, [recipes, meals, mealSharedAt, seenAt]);

  const missingKey = recipes.flatMap((r) => (r.photo && !urls[r.photo.thumbPath] ? [r.photo.thumbPath] : [])).join('|');
  useEffect(() => {
    if (!missingKey) return;
    let alive = true;
    void recipePhotoUrls(missingKey.split('|')).then((u) => alive && setUrls((prev) => ({ ...prev, ...u })));
    return () => {
      alive = false;
    };
  }, [missingKey]);

  const mealKey = tab === 'coach' ? meals.flatMap((m) => (m.photo && !urls[m.photo.thumbPath] ? [m.photo.thumbPath] : [])).join('|') : '';
  useEffect(() => {
    if (!mealKey) return;
    let alive = true;
    void coachMealPhotoUrls(mealKey.split('|')).then((u) => alive && setUrls((prev) => ({ ...prev, ...u })));
    return () => {
      alive = false;
    };
  }, [mealKey]);

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void Promise.all([reload(), loadMeals?.()]).finally(() => setRefreshing(false));
      }}
    >
      <View style={styles.header}>
        <BackButton testID="recipes-back" accessibilityLabel="Back" fallback="/food" />
        <View style={styles.flex}>
          <Text style={[font(700, 13), foodText.muted]}>Food</Text>
          <Text style={foodText.title} accessibilityRole="header" testID="recipes-title" {...titleFit('Recipes', large)}>
            Recipes
          </Text>
        </View>
        <ShoppingListButton testID="recipes-shopping-list" accent count={shoppingCount} />
      </View>

      <Segmented options={TABS} value={tab} onChange={setTab} label="Recipes" testIDPrefix="recipes-tab" kit fit />

      {fresh > 0 && tab === 'coach' ? (
        <View style={[styles.banner, lift()]} testID="recipes-new-banner" accessibilityRole="summary">
          <Text style={font(700, 14)}>{newSharesLine(fresh)}</Text>
        </View>
      ) : null}

      <RecipeFilterBar filters={filters} onChange={setFilters} matches={matches} testIDPrefix="recipes-filter">
        <View style={styles.search}>
          <SearchIcon />
          <FoodInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search recipes"
            accessibilityLabel="Search recipes"
            testID="recipes-search"
            autoCorrect={false}
            returnKeyType="search"
            wrapStyle={styles.flex}
            style={[font(500, 16), styles.input]}
          />
        </View>
      </RecipeFilterBar>

      {status === 'failed' || status === 'offline' ? (
        <ErrorText testID="recipes-error" code="food_list_failed">
          {status === 'offline' ? 'No signal. Check your connection and try again.' : "Couldn't load your recipes. Please try again."}
        </ErrorText>
      ) : null}

      {status === 'loading' ? (
        <Text style={[font(500, 15), foodText.muted]}>Loading…</Text>
      ) : shown.length === 0 ? (
        emptyText ? (
          <Text style={[font(500, 15), foodText.muted]} testID="recipes-empty">
            {emptyText}
          </Text>
        ) : null
      ) : (
        <View style={styles.list}>
          {shown.map((e) =>
            e.kind === 'recipe' ? (
              <RecipeRow
                key={e.item.id}
                recipe={e.item}
                photoUrl={e.item.photo ? urls[e.item.photo.thumbPath] : undefined}
                seenAt={seenAt}
                starred={favourites.has(e.item.id)}
                onOpen={() => push({ pathname: '/recipes/[id]', params: day ? { id: e.item.id, day } : { id: e.item.id } })}
                onStar={() => toggleStar(e.item.id)}
              />
            ) : (
              <MealRecipeRow
                key={e.item.id}
                meal={e.item}
                photoUrl={e.item.photo ? urls[e.item.photo.thumbPath] : undefined}
                fresh={e.sharedAt !== null && (seenAt === null || e.sharedAt > seenAt)}
                onOpen={() => push({ pathname: '/coach-meals/[id]', params: day ? { id: e.item.id, day } : { id: e.item.id } })}
              />
            ),
          )}
        </View>
      )}

      {tab === 'mine' ? <Button title="New recipe" variant="secondary" testID="recipes-new" onPress={() => push('/recipes/edit')} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  banner: { minHeight: 44, borderRadius: radius.input, backgroundColor: palette.card, paddingHorizontal: 14, paddingVertical: 10, justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line },
  input: { minHeight: 44 },
  list: { gap: 10 },
});
