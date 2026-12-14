import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IsoDateSchema, type IsoDate, dropUsdaDuplicates, foodErrorMessage, localToday, orderRefFoods, suggestedMealForDate, rankSearchResults, dropShownDuplicates, searchRowKeys, titleCaseIfShouting, regionServingHint, suggestFoodRegion, type FoodHit, type LoggableFood, type RefFood } from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { SearchIcon } from '@/components/food/icons';
import { ErrorText } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { FoodCallError, addFoodToMeal, deleteMealItem, fetchMealRefs, fetchMyFoods, findItemIdByKey, fetchFavouriteFoods, fetchRecentFoods, type ListedFood, searchFoods, searchRefFoods } from '@/lib/food-items-api';
import { addFoodToDayWithRetry } from '@/lib/add-food-flow';
import { getFoodTarget } from '@/lib/food-target';
import { useFood } from '@/lib/use-food';
import { initialQuery, quickAddDay, recentQuickAdd, regionsKey, runLocalFirstSearch, undoQuickAdd, UNDO_MS, usdaState } from '@/lib/food-search-flow';
import { markFoodRegionAsked, useFoodRegions } from '@/lib/use-food-regions';
import { setPickedFood } from '@/lib/food-pick';
import { useSession } from '@/lib/session';
import { contentMaxWidth, inputFill, palette, pressedOpacity } from '@/theme/theme';

const SEARCH_DELAY_MS = 450;
// Regional foods are searched in our own database, so they start sooner than the USDA call.
const LOCAL_DELAY_MS = 150;
/** A search still loading after this long says so (the server gives up after 8 s). */
const SLOW_AFTER_MS = 3000;

const SEARCH_FAILED = "Couldn't search foods. Please try again.";
const SEARCH_BUSY = 'Lots of people searching. Try again in a minute.';
const SEARCH_SLOW = 'The food database is slow. Try again.';
const errorText = (e: unknown) => {
  if (e instanceof FoodCallError && !e.offline) {
    if (e.code === 'food_search_busy' || e.code === '429') return SEARCH_BUSY;
    if (e.code === 'upstream_unavailable' || e.code === '502' || e.code === '504') return SEARCH_SLOW;
  }
  const m = foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.offline);
  return m.startsWith("Couldn't save") ? SEARCH_FAILED : m;
};
const macroLine = (kcal: number, p: number, c: number, f: number) => `${Math.round(kcal)} kcal · P ${Math.round(p)} · C ${Math.round(c)} · F ${Math.round(f)} per 100 g`;

/**
 * Add food: a big search box. Typing shows the client's own matches and regional foods at once, then USDA by name is added
 * below when it arrives ("Searching more…" until then; USDA never holds back the rest). Without typing:  the client's Favourites (hearted foods, at the saved serving), Recents (most recent first) and My foods (own foods and
 * the coach's pantry). Tapping a row opens its detail; "Create a food" makes a custom one. Needs a signal; offline the
 * lists say so instead of looking empty.
 */
export default function SearchFoodScreen() {
  const router = useRouter();
  const { session, workspace } = useSession();
  const params = useLocalSearchParams<{ day?: string; q?: string }>();
  const food = useFood();
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;

  // `q` comes from "Search foods for 'banana'" on Add a meal: the box starts filled and the search runs.
  const [query, setQuery] = useState(() => initialQuery(params.q));
  const term = query.trim();
  const searching = term.length >= 2;

  const [mine, setMine] = useState<LoggableFood[] | null>(null);
  const [recent, setRecent] = useState<ListedFood[] | null>(null);
  const [favs, setFavs] = useState<ListedFood[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const loadLists = useCallback(() => {
    if (!me || !workspaceId) return;
    setListError(null);
    // Favourites fail on their own: Recents and My foods still show.
    const favList = fetchFavouriteFoods(me).catch((e: unknown) => {
      setListError(errorText(e));
      return null;
    });
    void Promise.all([fetchMyFoods(workspaceId), fetchRecentFoods(me, workspaceId), favList]).then(
      ([m, r, fv]) => {
        setMine(m);
        setRecent(r);
        setFavs((v) => fv ?? v ?? []);
      },
      (e: unknown) => {
        setMine((v) => v ?? []);
        setRecent((v) => v ?? []);
        setFavs((v) => v ?? []);
        setListError(errorText(e));
      },
    );
  }, [me, workspaceId]);
  // Again whenever the screen comes back (a food was just created).
  useFocusEffect(loadLists);

  const { regions, suggest, save: saveRegions, dismissSuggest } = useFoodRegions(me);
  const suggested = suggestFoodRegion(suggest);
  const [chipError, setChipError] = useState(false);

  const [refHits, setRefHits] = useState<RefFood[] | null>(null);
  const [hits, setHits] = useState<FoodHit[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [tick, setTick] = useState(0);
  // True from the start of a search until USDA answers; the previous rows stay on screen meanwhile (no flicker while typing).
  const [usdaPending, setUsdaPending] = useState(false);
  useEffect(() => {
    setSearchError(null);
    setSlow(false);
    if (!searching) {
      setRefHits(null);
      setHits(null);
      setUsdaPending(false);
      return;
    }
    setUsdaPending(true);
    let alive = true;
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    // USDA is never waited for: the regional rows show as soon as they answer, USDA rows are added below when they arrive.
    const t = setTimeout(() => {
      slowTimer = setTimeout(() => alive && setSlow(true), SLOW_AFTER_MS);
      void runLocalFirstSearch(
        term,
        { ref: (q) => searchRefFoods(q, regions ?? null).then(orderRefFoods), usda: searchFoods },
        {
          onLocal: setRefHits,
          onUsda: (h) => {
            setHits(h);
            setUsdaPending(false);
          },
          onUsdaError: (e) => {
            setHits([]);
            setSearchError(errorText(e));
            setUsdaPending(false);
          },
          alive: () => alive,
        },
      );
    }, regions === undefined ? SEARCH_DELAY_MS : LOCAL_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(t);
      clearTimeout(slowTimer);
    };
    // `regions` is read through its joined key so a refocus does not re-search (USDA quota).
  }, [term, searching, tick, regionsKey(regions)]);

  const lower = term.toLowerCase();
  const matchMine = useMemo(() => (mine ?? []).filter((f) => !searching || f.snapshot.name.toLowerCase().includes(lower)), [mine, searching, lower]);
  const matchFavs = useMemo(() => (favs ?? []).filter((f) => !searching || f.snapshot.name.toLowerCase().includes(lower)), [favs, searching, lower]);
  // A favourite is listed once, in Favourites (not again in Recents).
  const matchRecent = useMemo(() => {
    const pinned = new Set((favs ?? []).map((f) => f.dbFoodId));
    return (recent ?? []).filter((f) => !pinned.has(f.dbFoodId) && (!searching || f.snapshot.name.toLowerCase().includes(lower)));
  }, [recent, favs, searching, lower]);

  const answerChip = async (yes: boolean) => {
    setChipError(false);
    if (yes && suggested) {
      // A failed save keeps the chip so Yes can be tapped again.
      if (await saveRegions([suggested.code])) {
        if (me) await markFoodRegionAsked(me);
      } else setChipError(true);
    } else {
      if (me) await markFoodRegionAsked(me);
      dismissSuggest();
    }
  };
  const day = params.day ? { day: params.day } : {};
  const open = (f: LoggableFood) => {
    setPickedFood(f);
    router.push({ pathname: '/food/detail', params: day });
  };
  // One list: regional and USDA rows together, ranked by how well the name matches (local first on ties), no source headings.
  // A food already under Recent matches, or listed twice (a local ref row and the live/cached USDA hit for the same fdcId), shows once; the local row wins.
  const merged = useMemo(() => {
    const items = [...(refHits ?? []).map((ref) => ({ ref, hit: null as FoodHit | null })), ...dropUsdaDuplicates(refHits ?? [], hits ?? []).map((hit) => ({ ref: null as RefFood | null, hit }))];
    const shown = matchRecent.flatMap((f) => searchRowKeys({ versionId: f.versionId, name: f.snapshot.name, brand: f.snapshot.brand }, true));
    const keys = (m: (typeof items)[number]) => (m.ref ? searchRowKeys({ versionId: m.ref.versionId, sourceId: m.ref.sourceId, name: m.ref.snapshot.name, brand: m.ref.snapshot.brand }, true) : searchRowKeys({ fdcId: m.hit!.fdcId, name: m.hit!.name, brand: m.hit!.brand }, true));
    return rankSearchResults(term, dropShownDuplicates(items, keys, shown), (m) => ({ name: m.ref?.snapshot.name ?? m.hit?.name ?? '', local: m.ref !== null, branded: m.hit?.brand != null }));
  }, [refHits, hits, term, matchRecent]);
  // One-tap "+" on a recent food: adds the serving and amount used last time to the meal chosen on Add a meal (else by the clock).
  const [added, setAdded] = useState<{ text: string; mealId: string; key: string; day: IsoDate } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);
  const [addError, setAddError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const quickBusy = useRef(false);
  // One key per add, kept for a retry after a lost reply; cleared on success so adding it again logs it again.
  const quickKeys = useRef(new Map<string, string>());
  async function quickAdd(f: LoggableFood) {
    if (quickBusy.current || !me || !workspaceId) return;
    const target = getFoodTarget();
    const keyId = quickKeys.current.get(f.versionId) ?? randomUUID();
    quickKeys.current.set(f.versionId, keyId);
    const item = recentQuickAdd(f, keyId);
    if (!item) return;
    quickBusy.current = true;
    setAddingId(f.versionId);
    setAddError(null);
    clearTimeout(undoTimer.current);
    setAdded(null);
    const meal = target?.meal ?? suggestedMealForDate(new Date());
    const addDay = quickAddDay(params.day, target?.day, localToday(), (d) => IsoDateSchema.safeParse(d).success);
    try {
      const mealId = await addFoodToDayWithRetry({ workspaceId, mealRefs: (d) => fetchMealRefs(me, workspaceId, d), add: addFoodToMeal }, meal, addDay, item, { isTransient: (e) => e instanceof FoodCallError && e.offline });
      quickKeys.current.delete(f.versionId);
      setAdded({ text: `Added ${f.snapshot.name} to ${meal}.`, mealId, key: keyId, day: addDay });
      clearTimeout(undoTimer.current);
      undoTimer.current = setTimeout(() => setAdded(null), UNDO_MS);
      void food?.loadDay(addDay);
    } catch (e) {
      setAddError(foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.offline));
    } finally {
      quickBusy.current = false;
      setAddingId(null);
    }
  }
  async function undoAdd() {
    const a = added;
    if (!a) return;
    clearTimeout(undoTimer.current);
    setAdded(null);
    try {
      await undoQuickAdd({ findItemId: findItemIdByKey, remove: deleteMealItem }, a.mealId, a.key);
      void food?.loadDay(a.day);
    } catch (e) {
      setAddError(foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.offline));
    }
  }
  const loaded = mine !== null && recent !== null && favs !== null;
  const state = usdaState({ localDone: refHits !== null, usdaDone: hits !== null && !usdaPending, usdaError: searchError !== null, localCount: (refHits?.length ?? 0) + matchFavs.length + matchRecent.length + matchMine.length, usdaCount: merged.filter((m) => m.hit).length });

  return (
    <SafeAreaView style={styles.fill} edges={['left', 'right', 'bottom']}>
      <ScrollView style={styles.fill} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <View style={styles.head}>
            <Text style={[foodText.title, styles.title, styles.flex]} accessibilityRole="header">
              Add food
            </Text>
            <CloseButton testID="search-food-close" onPress={() => router.back()} />
          </View>
          <View style={styles.search}>
            <SearchIcon />
            <FoodInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search foods by name"
              accessibilityLabel="Search foods by name"
              testID="food-search"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              wrapStyle={styles.flex}
              style={[font(700, 17), styles.searchInput]}
            />
          </View>
          {suggested ? (
            <View style={styles.chip} testID="food-region-chip">
              <Text style={[font(700, 15), styles.flex]}>Show {suggested.foods} foods first?</Text>
              <Pressable onPress={() => void answerChip(true)} accessibilityRole="button" accessibilityLabel={`Yes, show ${suggested.foods} foods first`} testID="food-region-yes" style={({ pressed }) => [styles.chipYes, pressed && { opacity: pressedOpacity }]}>
                <Text style={[font(800, 15), { color: palette.onSelected }]}>Yes</Text>
              </Pressable>
              <Pressable onPress={() => void answerChip(false)} accessibilityRole="button" accessibilityLabel="Not now" testID="food-region-no" style={({ pressed }) => [styles.chipNo, pressed && { opacity: pressedOpacity }]}>
                <Text style={font(700, 15)}>Not now</Text>
              </Pressable>
            </View>
          ) : null}
          {chipError ? (
            <ErrorText testID="food-region-save-error" code="form_save_failed" />
          ) : null}
          <Pressable
            onPress={() => router.push({ pathname: '/food/custom', params: day })}
            accessibilityRole="button"
            accessibilityLabel="Create a food"
            testID="food-create"
            style={({ pressed }) => [styles.create, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={font(700, 15)}>+ Create a food</Text>
          </Pressable>
          {listError ? (
            <ErrorText testID="food-list-error" code="food_list_failed">
              {listError}
            </ErrorText>
          ) : null}

          {added ? (
            <View style={styles.quiet} testID="food-quick-added">
              <Text style={[font(700, 14), styles.flex]} accessibilityLiveRegion="polite">
                {added.text}
              </Text>
              <Pressable onPress={() => void undoAdd()} accessibilityRole="button" accessibilityLabel="Undo" testID="food-quick-undo" hitSlop={8} style={({ pressed }) => [styles.retry, pressed && { opacity: pressedOpacity }]}>
                <Text style={font(800, 14)}>Undo</Text>
              </Pressable>
            </View>
          ) : null}
          {addError ? (
            <ErrorText testID="food-quick-add-error" code="food_add_failed">
              {addError}
            </ErrorText>
          ) : null}
          {matchFavs.length > 0 ? <Section title={searching ? 'Favourite matches' : 'Favourites'}>{matchFavs.map((f) => <Row key={f.versionId} testID={`food-fav-${f.snapshot.name}`} name={f.snapshot.name} meta={f.snapshot.brand} line={macroLine(f.snapshot.per100g.kcal, f.snapshot.per100g.protein, f.snapshot.per100g.carbs, f.snapshot.per100g.fat)} onPress={() => open(f)} onAdd={recentQuickAdd(f, '') ? () => void quickAdd(f) : undefined} adding={addingId === f.versionId} />)}</Section> : null}
          {matchRecent.length > 0 ? <Section title={searching ? 'Recent matches' : 'Recent'}>{matchRecent.map((f) => <Row key={f.versionId} testID={`food-recent-${f.snapshot.name}`} name={f.snapshot.name} meta={f.snapshot.brand} line={macroLine(f.snapshot.per100g.kcal, f.snapshot.per100g.protein, f.snapshot.per100g.carbs, f.snapshot.per100g.fat)} onPress={() => open(f)} onAdd={recentQuickAdd(f, '') ? () => void quickAdd(f) : undefined} adding={addingId === f.versionId} />)}</Section> : null}
          {matchMine.length > 0 ? <Section title="My foods">{matchMine.map((f) => <Row key={f.versionId} testID={`food-mine-${f.snapshot.name}`} name={f.snapshot.name} meta={f.snapshot.brand} line={macroLine(f.snapshot.per100g.kcal, f.snapshot.per100g.protein, f.snapshot.per100g.carbs, f.snapshot.per100g.fat)} onPress={() => open(f)} />)}</Section> : null}

          {searching ? (
            <View style={styles.section}>
              {merged.map((m) =>
                m.ref ? (
                  <Row
                    key={m.ref.versionId}
                    testID={`food-ref-${m.ref.snapshot.name}`}
                    name={m.ref.snapshot.name}
                    meta={regionServingHint(m.ref.snapshot.servings, m.ref.regions)}
                    line={macroLine(m.ref.snapshot.per100g.kcal, m.ref.snapshot.per100g.protein, m.ref.snapshot.per100g.carbs, m.ref.snapshot.per100g.fat)}
                    onPress={() => open(m.ref!)}
                  />
                ) : (
                  <Row
                    key={m.hit!.fdcId}
                    testID={`food-hit-${m.hit!.fdcId}`}
                    name={titleCaseIfShouting(m.hit!.name)}
                    meta={m.hit!.brand ? titleCaseIfShouting(m.hit!.brand) : null}
                    line={macroLine(m.hit!.kcal, m.hit!.protein, m.hit!.carbs, m.hit!.fat)}
                    onPress={() => router.push({ pathname: '/food/detail', params: { fdcId: m.hit!.fdcId, ...day } })}
                  />
                ),
              )}
              {state === 'error' ? (
                <View style={styles.quiet} testID="food-search-error">
                  <Text style={[font(500, 14), foodText.muted, styles.flex]} accessibilityLiveRegion="polite">
                    {merged.length > 0 ? "Couldn't load more foods." : (searchError ?? "Couldn't search foods.")}
                  </Text>
                  <Pressable onPress={() => setTick((n) => n + 1)} accessibilityRole="button" accessibilityLabel="Retry" testID="food-search-retry" hitSlop={8} style={({ pressed }) => [styles.retry, pressed && { opacity: pressedOpacity }]}>
                    <Text style={font(700, 14)}>Retry</Text>
                  </Pressable>
                </View>
              ) : state === 'searching' ? (
                <View style={styles.more} testID="food-search-loading" accessibilityRole="progressbar" accessibilityLabel="Searching more">
                  <ActivityIndicator color={palette.text2} />
                  <Text style={[font(500, 15), foodText.muted]} testID={slow ? 'food-search-slow' : undefined} accessibilityLiveRegion="polite">
                    {slow ? 'Still searching…' : 'Searching more…'}
                  </Text>
                </View>
              ) : state === 'empty' ? (
                <Text style={[font(500, 15), foodText.muted, styles.state]} testID="food-search-empty">
                  No foods match. Try another word, or create the food.
                </Text>
              ) : null}
            </View>
          ) : loaded && matchFavs.length === 0 && matchRecent.length === 0 && matchMine.length === 0 && !listError ? (
            <Text style={[font(500, 15), foodText.muted, styles.state]} testID="food-empty">
              Search for a food above, or create your own. Foods you log show up here.
            </Text>
          ) : !loaded ? (
            <View style={styles.state} testID="food-lists-loading">
              <ActivityIndicator color={palette.text2} />
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={foodText.overline} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.divider} />
      {children}
    </View>
  );
}

function Row({ name, meta, line, onPress, onAdd, adding, testID }: { name: string; meta: string | null; line: string; onPress: () => void; onAdd?: () => void; adding?: boolean; testID: string }) {
  return (
    <Fragment>
      <View style={styles.row}>
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={[name, meta, line].filter(Boolean).join(', ')}
          testID={testID}
          style={({ pressed }) => [styles.flex, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={font(700, 16)} numberOfLines={2}>
            {name}
          </Text>
          {meta ? <Text style={[font(500, 13), foodText.muted]}>{meta}</Text> : null}
          <Text style={[font(500, 13), foodText.muted]}>{line}</Text>
        </Pressable>
        {onAdd ? (
          <Pressable
            onPress={onAdd}
            disabled={adding}
            accessibilityRole="button"
            accessibilityLabel={`Add ${name} again`}
            accessibilityState={{ disabled: !!adding }}
            testID={`${testID}-add`}
            style={({ pressed }) => [styles.plus, pressed && { opacity: pressedOpacity }]}
          >
            {adding ? <ActivityIndicator color={palette.text2} /> : <Text style={font(800, 22)}>+</Text>}
          </Pressable>
        ) : null}
      </View>
      <View style={styles.divider} />
    </Fragment>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  scroll: { paddingTop: 16, paddingBottom: 96 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', paddingHorizontal: 16, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  title: { fontSize: 26 },
  // The search box carries the brand colour (owner round 2: it was barely noticeable).
  search: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, borderRadius: 16, borderWidth: 2, borderColor: palette.primary, backgroundColor: inputFill },
  searchInput: { minHeight: 48 },
  create: { minHeight: 44, alignSelf: 'flex-start', paddingHorizontal: 16, borderRadius: 22, borderWidth: 1.5, borderColor: palette.borderStrong, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 6, marginTop: 8 },
  divider: { height: 1, backgroundColor: palette.divider },
  row: { minHeight: 56, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
  state: { paddingVertical: 24, alignItems: 'center', gap: 12 },
  quiet: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  retry: { minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  plus: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: palette.borderStrong, alignItems: 'center', justifyContent: 'center' },
  more: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: palette.divider, backgroundColor: palette.card },
  chipYes: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: palette.selected, alignItems: 'center', justifyContent: 'center' },
  chipNo: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1.5, borderColor: palette.borderStrong, alignItems: 'center', justifyContent: 'center' },
});
