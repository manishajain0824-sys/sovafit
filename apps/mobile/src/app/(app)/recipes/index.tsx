import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { RecipeFilterBar } from '@/components/food/recipe-filters';
import { RecipeRow } from '@/components/food/recipe-row';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { ChefHatIcon, SearchIcon } from '@/components/food/icons';
import { PlusMark } from '@/components/food/meal-type-icon';
import { Segmented } from '@/components/progress/parts';
import { Button, ErrorText, Screen } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { NO_RECIPE_FILTERS, filterRecipes, type RecipeFilters } from '@caltracker/shared';
import { recipePhotoUrls } from '@/lib/recipes-api';
import { RECIPE_TABS, newSharesLine, recipesForTab, searchRecipes, type RecipeTab } from '@/lib/recipes-logic';
import { useRecipes } from '@/lib/use-recipes';
import { useSession } from '@/lib/session';
import { COACH_CHAT_HREF } from '@/lib/coach-nav';
import { painterCardStyle } from '@/components/ui/painter-style';
import { palette, pressedOpacity, radius, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** The empty tab: a title and one line (the buttons depend on the tab). */
const EMPTY: Record<RecipeTab, { title: string; text: string }> = {
  coach: { title: 'No recipes from your coach yet', text: 'Recipes your coach shares with you show up here.' },
  mine: { title: 'No recipes of your own yet', text: 'Build one and it is saved here, ready to log.' },
  favourites: { title: 'No favourites yet', text: 'Tap the star on a recipe to keep it here.' },
};
/** "From your coach" is the longest label, so its column is wider. */
const TAB_WEIGHTS: Partial<Record<RecipeTab, number>> = { coach: 1.7, mine: 0.9, favourites: 1.3 };

/**
 * Food > Recipes (mockup 6): "From your coach", "Mine" and "Favourites", search, a line when new recipes were shared
 * (the bell says the same), and one card per recipe with a star. Stars live on this phone.
 */
export default function RecipesScreen() {
  const router = useRouter();
  const { lift, scheme, colors } = useTheme();
  const { session } = useSession();
  const me = session?.user.id ?? null;
  const { recipes, favourites, seenAt, status, reload, toggleStar } = useRecipes();
  const [tab, setTab] = useState<RecipeTab>('coach');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<RecipeFilters>(NO_RECIPE_FILTERS);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);

  const tabList = useMemo(() => recipesForTab(recipes, tab, favourites, me), [recipes, tab, favourites, me]);
  const matches = (f: RecipeFilters) => searchRecipes(filterRecipes(tabList, f), query).length;
  const shown = useMemo(() => searchRecipes(filterRecipes(tabList, filters), query), [tabList, filters, query]);
  // A tab with nothing in it: no search or filters until something is there (a search that finds nothing keeps them).
  const tabEmpty = status !== 'loading' && tabList.length === 0;
  const fresh = useMemo(() => recipes.filter((r) => r.sharedAt !== null && (seenAt === null || r.sharedAt > seenAt)).length, [recipes, seenAt]);

  const missingKey = recipes.flatMap((r) => (r.photo && !urls[r.photo.thumbPath] ? [r.photo.thumbPath] : [])).join('|');
  useEffect(() => {
    if (!missingKey) return;
    let alive = true;
    void recipePhotoUrls(missingKey.split('|')).then((u) => alive && setUrls((prev) => ({ ...prev, ...u })));
    return () => {
      alive = false;
    };
  }, [missingKey]);

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void reload().finally(() => setRefreshing(false));
      }}
    >
      <View style={styles.header}>
        <BackButton testID="recipes-back" accessibilityLabel="Back" fallback="/food" />
        <View style={styles.flex}>
          <Text style={[font(700, 13), foodText.muted]}>Food</Text>
          <Text style={foodText.title} accessibilityRole="header" testID="recipes-title">
            Recipes
          </Text>
        </View>
        <Pressable
          onPress={() => router.push('/recipes/edit')}
          accessibilityRole="button"
          accessibilityLabel="New recipe"
          testID="recipes-new"
          style={({ pressed }) => [styles.plus, { backgroundColor: colors.primary }, pressed && { opacity: pressedOpacity }]}
        >
          <PlusMark size={20} />
        </Pressable>
      </View>

      <Segmented options={RECIPE_TABS} value={tab} onChange={setTab} label="Recipes" testIDPrefix="recipes-tab" kit weights={TAB_WEIGHTS} />

      {fresh > 0 && tab === 'coach' ? (
        <View style={[styles.banner, lift()]} testID="recipes-new-banner" accessibilityRole="summary">
          <Text style={font(700, 14)}>{newSharesLine(fresh)}</Text>
        </View>
      ) : null}

      {tabEmpty ? null : (
        <>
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

      <RecipeFilterBar filters={filters} onChange={setFilters} matches={matches} testIDPrefix="recipes-filter" />
        </>
      )}

      {status === 'failed' || status === 'offline' ? (
        <ErrorText testID="recipes-error" code="food_list_failed">
          {status === 'offline' ? 'No signal. Check your connection and try again.' : "Couldn't load your recipes. Please try again."}
        </ErrorText>
      ) : null}

      {status === 'loading' ? (
        <Text style={[font(500, 15), foodText.muted]}>Loading…</Text>
      ) : tabEmpty ? (
        <View style={[painterCardStyle('tile', scheme), styles.emptyCard]} testID="recipes-empty">
          <View style={[styles.emptyTile, { backgroundColor: colors.track }]}>
            <ChefHatIcon size={28} color={colors.accentText} />
          </View>
          <Text style={[font(800, 18), styles.center]} accessibilityRole="header">
            {EMPTY[tab].title}
          </Text>
          <Text style={[font(500, 15), foodText.muted, styles.center]}>{EMPTY[tab].text}</Text>
          {tab === 'coach' ? (
            <Button title="Ask your coach for recipes" testID="recipes-ask-coach" onPress={() => router.push(COACH_CHAT_HREF)} />
          ) : null}
          {tab !== 'favourites' ? (
            <Button title="Make your own recipe" variant="secondary" testID="recipes-make-own" onPress={() => router.push('/recipes/edit')} />
          ) : null}
        </View>
      ) : shown.length === 0 ? (
        <Text style={[font(500, 15), foodText.muted]} testID="recipes-no-match">
          No recipes match that search.
        </Text>
      ) : (
        <>
          <View style={styles.countRow}>
            <Text style={[font(700, 13), foodText.muted]} testID="recipes-count">
              {shown.length} {shown.length === 1 ? 'recipe' : 'recipes'}
            </Text>
            {fresh > 0 ? (
              <Text style={[font(800, 13), { color: colors.accentText }]} testID="recipes-just-shared">
                {fresh} just shared
              </Text>
            ) : null}
          </View>
          <View style={styles.list}>
            {shown.map((r) => (
              <RecipeRow
                key={r.id}
                recipe={r}
                photoUrl={r.photo ? urls[r.photo.thumbPath] : undefined}
                seenAt={seenAt}
                starred={favourites.has(r.id)}
                onOpen={() => router.push({ pathname: '/recipes/[id]', params: { id: r.id } })}
                onStar={() => toggleStar(r.id)}
              />
            ))}
          </View>
        </>
      )}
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
  plus: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  emptyCard: { alignItems: 'center', gap: space[3], padding: space[6] },
  emptyTile: { width: 56, height: 56, borderRadius: radius.input, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  countRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
