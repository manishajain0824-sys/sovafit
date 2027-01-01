import { useLocalSearchParams } from 'expo-router';
import { LARGE_TEXT_SCALE, titleFit } from '@/lib/large-text';
import { useLargeText } from '@/lib/use-large-text';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { usePushOnce } from '@/lib/use-push-once';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PeopleIcon } from '@/components/coach/icons';
import { StyleSheet, Text, View, type ColorValue } from 'react-native';
import { RecipeFilterBar } from '@/components/food/recipe-filters';
import { MealRecipeRow, RecipeRow } from '@/components/food/recipe-row';
import { SharedRecipeCard } from '@/components/food/shared-recipe-card';
import { NoSignalIcon, NoSignalLine, SharedRecipeShapes, StateCard } from '@/components/food/shared-states';
import { RecipeTabIcon } from '@/components/food/recipe-tab-icons';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { ShoppingListButton } from '@/components/food/shopping-list-button';
import { InfoIcon, PlusIcon, SearchIcon } from '@/components/food/icons';
import { NewRecipePill } from '@/components/food/new-recipe-pill';
import { Segmented } from '@/components/progress/parts';
import { Button, ErrorText, Screen } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { NO_RECIPE_FILTERS, activeFilterCount, coachTabList, filterRecipes, libraryNumbersLine, type ClientEntry, type CoachMeal, type RecipeFilters } from '@caltracker/shared';
import { coachMealPhotoUrls } from '@/lib/coach-meals-api';
import { recipePhotoUrls } from '@/lib/recipes-api';
import { newSharesLine, recipesEmptyText, recipesForTab, searchRecipes, type RecipeItem, type RecipeTab } from '@/lib/recipes-logic';
import { useFood } from '@/lib/use-food';
import { useRecipes } from '@/lib/use-recipes';
import { SHARED_EMPTY, SHARED_OFFLINE, memberRecipes, recipeTabs, sharedListState } from '@/lib/shared-recipes-logic';
import { useCommunity } from '@/lib/use-community';
import { useCommunityRecipes } from '@/lib/use-new-stickers';
import { useSharedRecipes } from '@/lib/use-shared-recipes';
import { useSession } from '@/lib/session';
import { useShoppingCount } from '@/lib/use-shopping-count';
import { palette, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const tabsFor = (sharing: boolean) =>
  recipeTabs(sharing).map((t) => ({ ...t, icon: (color: ColorValue) => (sharing && t.key === 'coach' ? <PeopleIcon size={18} color={color} /> : <RecipeTabIcon tab={t.key} color={color} />) }));

/**
 * Food > Recipes (mockup 6): "From coach", "Mine" and "Favourites", search, a line when new recipes were shared
 * (the bell says the same), and one card per recipe with a star. Stars live on this phone. "From coach" also holds
 * the coach's quick recipes (Meals), which open their own page. Once recipes can be shared, "From coach" becomes
 * "Shared": the coach's first, then other members' and my own shares, on small cards (drawing v3 0-shared).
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
  const sharing = useCommunityRecipes();
  const shared = sharing && tab === 'coach';
  const members = useSharedRecipes(shared, me ?? '');
  const { reported, blocked } = useCommunity();
  const hidden = useMemo(() => new Set([...reported, ...blocked]), [reported, blocked]);
  const theirs = useCallback(
    (f: RecipeFilters) => (shared ? memberRecipes(members.shares, { me: me ?? '', query, filters: f, copies: members.copies, hidden }) : []),
    [shared, members.shares, members.copies, me, query, hidden],
  );

  const tabList = useMemo(() => recipesForTab(recipes, tab, favourites, me), [recipes, tab, favourites, me]);
  const list = useCallback(
    (f: RecipeFilters): ClientEntry<RecipeItem, CoachMeal>[] =>
      tab === 'coach'
        ? coachTabList(tabList, meals, mealSharedAt, { query, filters: f })
        : searchRecipes(filterRecipes(tabList, f), query).map((item) => ({ kind: 'recipe', item, sharedAt: item.sharedAt })),
    [tab, tabList, meals, mealSharedAt, query],
  );
  const matches = (f: RecipeFilters) => list(f).length + theirs(f).length;
  const searching = query.trim() !== '' || activeFilterCount(filters) > 0;
  const emptyText = recipesEmptyText(tab, status, searching);
  const shown = useMemo(() => list(filters), [list, filters]);
  const others = useMemo(() => theirs(filters), [theirs, filters]);
  const sharedState = sharedListState({ coach: status, members: members.status, count: shown.length + others.length, searching });
  // Nothing to search without a connection (drawing 29).
  const noConnection = shared && sharedState.box === 'offline';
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

  const sharedKey = others.flatMap((e) => (e.share.photo && !urls[e.share.photo.thumbPath] ? [e.share.photo.thumbPath] : [])).join('|');
  useEffect(() => {
    if (!sharedKey) return;
    let alive = true;
    void recipePhotoUrls(sharedKey.split('|')).then((u) => alive && setUrls((prev) => ({ ...prev, ...u })));
    return () => {
      alive = false;
    };
  }, [sharedKey]);

  const openRecipe = (id: string) => push({ pathname: '/recipes/[id]', params: day ? { id, day } : { id } });
  const openMeal = (id: string) => push({ pathname: '/coach-meals/[id]', params: day ? { id, day } : { id } });
  const retry = () => void Promise.all([reload(), loadMeals?.(), members.reload()]);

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
        void Promise.all([reload(), loadMeals?.(), members.reload()]).finally(() => setRefreshing(false));
      }}
    >
      <View style={styles.header}>
        <BackButton testID="recipes-back" accessibilityLabel="Back" fallback="/food" />
        <View style={styles.flex}>
          <Text style={[font(700, 13), foodText.muted]} maxFontSizeMultiplier={LARGE_TEXT_SCALE}>Food</Text>
          <Text style={foodText.title} accessibilityRole="header" testID="recipes-title" {...titleFit('Recipes', large)}>
            Recipes
          </Text>
        </View>
        <NewRecipePill onPress={() => push('/recipes/edit')} />
        <ShoppingListButton testID="recipes-shopping-list" accent count={shoppingCount} />
      </View>

      <Segmented options={tabsFor(sharing)} value={tab} onChange={setTab} label="Recipes" testIDPrefix="recipes-tab" kit fit />

      {fresh > 0 && tab === 'coach' ? (
        <View style={[styles.banner, lift()]} testID="recipes-new-banner" accessibilityRole="summary">
          <Text style={font(700, 14)}>{newSharesLine(fresh)}</Text>
        </View>
      ) : null}

      <RecipeFilterBar filters={filters} onChange={setFilters} matches={matches} testIDPrefix="recipes-filter" disabled={noConnection}>
        <View style={[styles.search, noConnection && styles.off]}>
          <SearchIcon />
          <FoodInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search recipes"
            accessibilityLabel="Search recipes"
            testID="recipes-search"
            editable={!noConnection}
            autoCorrect={false}
            returnKeyType="search"
            wrapStyle={styles.flex}
            style={[font(500, 16), styles.input]}
          />
        </View>
      </RecipeFilterBar>

      {shared ? (
        <>
          {sharedState.banner === 'offline' ? <NoSignalLine /> : null}
          {sharedState.banner === 'failed' ? (
            <>
              <ErrorText testID="recipes-error" code="food_list_failed" icon={<InfoIcon size={20} color={palette.error} />}>
                Couldn’t load your recipes. Please try again.
              </ErrorText>
              <Button title="Retry" variant="secondary" testID="recipes-retry" onPress={retry} />
            </>
          ) : null}
          {sharedState.loading ? <SharedRecipeShapes /> : null}
          {sharedState.noMatch ? (
            <Text style={[font(500, 15), foodText.muted]} testID="recipes-empty">
              No recipes match that search.
            </Text>
          ) : null}
          {sharedState.box === 'empty' ? (
            <StateCard testID="recipes-shared-empty" icon={<PeopleIcon size={32} color={palette.primary} />} title={SHARED_EMPTY.title} body={SHARED_EMPTY.body} button={SHARED_EMPTY.button} onPress={() => setTab('mine')} />
          ) : null}
          {sharedState.box === 'offline' ? (
            <StateCard testID="recipes-shared-offline" icon={<NoSignalIcon />} title={SHARED_OFFLINE.title} body={SHARED_OFFLINE.body} button={SHARED_OFFLINE.button} onPress={retry} />
          ) : null}
          {shown.length + others.length > 0 ? (
            <View style={styles.list}>
              {shown.map((e) => (
                <SharedRecipeCard
                  key={e.item.id}
                  testID={e.kind === 'recipe' ? `recipe-${e.item.id}` : `coach-meal-${e.item.name}`}
                  name={e.item.name}
                  meta={e.kind === 'recipe' ? libraryNumbersLine(e.item.perServing.kcal, e.item.perServing.protein) : libraryNumbersLine(e.item.macros.calories, e.item.macros.protein)}
                  categories={e.kind === 'recipe' ? e.item.categories : []}
                  photoUrl={e.item.photo ? urls[e.item.photo.thumbPath] : undefined}
                  hasPhoto={e.item.photo !== null}
                  tag={{ kind: 'coach', label: 'Coach' }}
                  fresh={e.sharedAt !== null && (seenAt === null || e.sharedAt > seenAt)}
                  star={e.kind === 'recipe' ? { on: favourites.has(e.item.id), onToggle: () => toggleStar(e.item.id), testID: `recipe-star-${e.item.id}` } : undefined}
                  onOpen={() => (e.kind === 'recipe' ? openRecipe(e.item.id) : openMeal(e.item.id))}
                />
              ))}
              {others.map(({ share, tag, saved }) => (
                <SharedRecipeCard
                  key={share.id}
                  testID={`shared-recipe-${share.id}`}
                  name={share.name}
                  meta={libraryNumbersLine(share.perServing.kcal, share.perServing.protein)}
                  categories={share.categories}
                  photoUrl={share.photo ? urls[share.photo.thumbPath] : undefined}
                  hasPhoto={share.photo !== null}
                  tag={tag}
                  saved={saved}
                  onOpen={() => (tag.kind === 'you' ? openRecipe(share.recipeId) : push({ pathname: '/recipes/shared/[id]', params: { id: share.id } }))}
                />
              ))}
            </View>
          ) : null}
        </>
      ) : (
        <>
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
                    onOpen={() => openRecipe(e.item.id)}
                    onStar={() => toggleStar(e.item.id)}
                  />
                ) : (
                  <MealRecipeRow
                    key={e.item.id}
                    meal={e.item}
                    photoUrl={e.item.photo ? urls[e.item.photo.thumbPath] : undefined}
                    fresh={e.sharedAt !== null && (seenAt === null || e.sharedAt > seenAt)}
                    onOpen={() => openMeal(e.item.id)}
                  />
                ),
              )}
            </View>
          )}
        </>
      )}

      {tab === 'mine' ? <Button title="New recipe" variant="secondary" testID="recipes-new" icon={(color) => <PlusIcon size={18} color={color} />} iconBefore onPress={() => push('/recipes/edit')} /> : null}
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
  off: { opacity: 0.45 },
});
