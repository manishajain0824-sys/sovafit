import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IsoDateSchema, type IsoDate, foodErrorMessage, localToday, recentDayLabel, suggestedMealForDate, titleCaseIfShouting, regionServingHint, suggestFoodRegion, type LoggableFood, customFoodLabel } from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { FoodChip, FoodGroup, FoodPill, FoodPlusButton, FoodSectionLabel, FoodSkeleton } from '@/components/food/food-ui';
import { BarcodeIcon, SearchIcon } from '@/components/food/icons';
import { ServingSheet, type ServingTarget } from '@/components/food/serving-sheet';
import { undoBarStyle } from '@/components/ui/painter-food';
import { painterCardStyle } from '@/components/ui/painter-style';
import { ErrorText } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { tapHaptic } from '@/lib/log-notifications';
import { FoodCallError, addFoodToMeal, deleteMealItem, fetchMealRefs, fetchMyFoods, findItemIdByKey, fetchFavouriteFoods, fetchRecentFoods, type ListedFood, type NewItem } from '@/lib/food-items-api';
import { addFoodToDayWithRetry } from '@/lib/add-food-flow';
import type { QuickItem } from '@/lib/quick-add';
import { getFoodTarget } from '@/lib/food-target';
import { useFood } from '@/lib/use-food';
import { initialQuery, mergeSearchResults, myFoodQuickAdd, quickAddDay, recentQuickAdd, undoQuickAddSafely, UNDO_MS } from '@/lib/food-search-flow';
import { searchErrorText, useFoodSearch } from '@/lib/use-food-search';
import { markFoodRegionAsked, useFoodRegions } from '@/lib/use-food-regions';
import { setPickedFood } from '@/lib/food-pick';
import { DEFAULT_FOOD_LIST, FOOD_LIST_CHIPS, FOOD_LIST_EMPTY, foodListEmpty, shownFoodLists, type FoodListKey } from '@/lib/food-list-chips';
import { useSession } from '@/lib/session';
import { useTheme } from '@/theme/use-theme';
import { contentMaxWidth, inputFill, palette, pressedOpacity } from '@/theme/theme';

const SEARCH_DELAY_MS = 450;
// Regional foods are searched in our own database, so they start sooner than the USDA call.
const LOCAL_DELAY_MS = 150;

const macroLine = (kcal: number, p: number, c: number, f: number) => `${Math.round(kcal)} kcal · P ${Math.round(p)} · C ${Math.round(c)} · F ${Math.round(f)} per 100 g`;

/**
 * Add food: a big search box. Typing shows the client's own matches and regional foods at once, then USDA by name is added
 * below when it arrives ("Searching more…" until then; USDA never holds back the rest). Without typing, two chips pick one list:
 * Recent (Favourites, hearted foods at the saved serving, then Recents, most recent first) or My foods (own foods and
 * the coach's pantry); both lists' rows have the quick-add +. Tapping a row opens its detail; "Create a food" makes a custom one. Needs a signal; offline the
 * lists say so instead of looking empty.
 */
export default function SearchFoodScreen() {
  const { scheme } = useTheme();
  const inv = undoBarStyle(scheme);
  const router = useRouter();
  const { session, workspace } = useSession();
  const params = useLocalSearchParams<{ day?: string; q?: string; pick?: string }>();
  const food = useFood();
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;

  // `q` comes from "Search foods for 'banana'" on Add a meal: the box starts filled and the search runs.
  const [query, setQuery] = useState(() => initialQuery(params.q));
  const term = query.trim();
  const searching = term.length >= 2;
  const [list, setList] = useState<FoodListKey>(DEFAULT_FOOD_LIST);
  const show = shownFoodLists(searching, list);

  const [mine, setMine] = useState<LoggableFood[] | null>(null);
  const [recent, setRecent] = useState<ListedFood[] | null>(null);
  const [favs, setFavs] = useState<ListedFood[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const loadLists = useCallback(() => {
    if (!me || !workspaceId) return;
    setListError(null);
    // Favourites fail on their own: Recents and My foods still show.
    const favList = fetchFavouriteFoods(me).catch((e: unknown) => {
      setListError(searchErrorText(e));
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
        setListError(searchErrorText(e));
      },
    );
  }, [me, workspaceId]);
  // Again whenever the screen comes back (a food was just created).
  useFocusEffect(loadLists);

  const { regions, suggest, save: saveRegions, dismissSuggest } = useFoodRegions(me);
  const suggested = suggestFoodRegion(suggest);
  const [chipError, setChipError] = useState(false);

  const { refHits, hits, searchError, slow, retry, phase } = useFoodSearch(term, regions, { known: LOCAL_DELAY_MS, unknown: SEARCH_DELAY_MS });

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
  // Picking an ingredient for my own recipe: foods open as usual, but nothing is quick-added to a meal, and the detail adds to the recipe.
  const picking = params.pick === 'recipe';
  const openParams = picking ? { ...day, pick: 'recipe' } : day;
  const open = (f: LoggableFood) => {
    setPickedFood(f);
    router.push({ pathname: '/food/detail', params: openParams });
  };
  // One list: regional and USDA rows together, ranked by how well the name matches (local first on ties), no source headings.
  // A food already under Recent matches, or listed twice (a local ref row and the live/cached USDA hit for the same fdcId), shows once; the local row wins.
  const merged = useMemo(() => mergeSearchResults(term, refHits ?? [], hits ?? [], matchRecent), [refHits, hits, term, matchRecent]);
  // One-tap "+" on a recent food: adds the serving and amount used last time to the meal chosen on Add a meal (else by the clock).
  const [added, setAdded] = useState<{ text: string; mealId: string; key: string; day: IsoDate; meal: string } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);
  const [addError, setAddError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const quickBusy = useRef(false);
  // One key per add, kept for a retry after a lost reply; cleared on success so adding it again logs it again.
  const quickKeys = useRef(new Map<string, string>());
  // "+" opens the serving box (MJ, 24 Dec), starting at the amount used last time; its button adds.
  const [box, setBox] = useState<Extract<ServingTarget, { kind: 'food' }> | null>(null);
  const openBox = (f: LoggableFood, start: NewItem | null) => {
    if (quickBusy.current || !start) return;
    Keyboard.dismiss();
    setAddError(null);
    setBox({ kind: 'food', key: f.versionId, name: f.snapshot.name, food: { ...f, last: { servingLabel: start.servingLabel, quantity: start.quantity } }, loadError: null });
  };
  const boxMeal = getFoodTarget()?.meal ?? suggestedMealForDate(new Date());
  async function quickAdd(f: LoggableFood, chosen: QuickItem) {
    if (quickBusy.current || !me || !workspaceId) return;
    const target = getFoodTarget();
    // The amount is part of the key: another amount after a lost reply is another add, not a retry.
    const keyAt = `${f.versionId}|${chosen.servingLabel}|${chosen.quantity}`;
    const keyId = quickKeys.current.get(keyAt) ?? randomUUID();
    quickKeys.current.set(keyAt, keyId);
    const item: NewItem = { ...chosen, key: keyId };
    quickBusy.current = true;
    setAddingId(f.versionId);
    setAddError(null);
    clearTimeout(undoTimer.current);
    setAdded(null);
    const meal = target?.meal ?? suggestedMealForDate(new Date());
    const addDay = quickAddDay(params.day, target?.day, localToday(), (d) => IsoDateSchema.safeParse(d).success);
    try {
      const mealId = await addFoodToDayWithRetry({ workspaceId, mealRefs: (d) => fetchMealRefs(me, workspaceId, d), add: addFoodToMeal }, meal, addDay, item, { isTransient: (e) => e instanceof FoodCallError && e.offline });
      quickKeys.current.delete(keyAt);
      tapHaptic();
      setBox(null);
      setAdded({ text: `Added ${f.snapshot.name} to ${meal}.`, mealId, key: keyId, day: addDay, meal });
      clearTimeout(undoTimer.current);
      undoTimer.current = setTimeout(() => setAdded(null), UNDO_MS);
      void food?.loadDay(addDay);
    } catch (e) {
      setAddError(foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal));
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
    const r = await undoQuickAddSafely({ findItemId: findItemIdByKey, remove: deleteMealItem, tidy: async (id) => food?.tidyMeal(id) }, a.mealId, a.key, a.meal);
    // Reload either way, so the day shows what is really there.
    void food?.loadDay(a.day);
    if (!r.ok) setAddError(r.text);
  }
  // Recent and Favourite rows give a My foods row the amount it was last logged with.
  const logged = useMemo(() => [...(recent ?? []), ...(favs ?? [])], [recent, favs]);
  const loaded = mine !== null && recent !== null && favs !== null;
  const state = phase((refHits?.length ?? 0) + matchFavs.length + matchRecent.length + matchMine.length, merged.filter((m) => m.hit).length);

  return (
    <SafeAreaView style={styles.fill} edges={['left', 'right', 'bottom']}>
      <ScrollView style={styles.fill} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <View style={styles.head}>
            <Text style={[foodText.title, styles.flex]} accessibilityRole="header">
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
            <Pressable
              onPress={() => router.push({ pathname: '/food/scan', params: day })}
              accessibilityRole="button"
              accessibilityLabel="Scan a barcode"
              testID="food-scan"
              ph-label="log_scan_barcode"
              hitSlop={4}
              style={({ pressed }) => [styles.scan, pressed && { opacity: pressedOpacity }]}
            >
              <BarcodeIcon />
              <Text style={font(700, 15)}>Scan</Text>
            </Pressable>
          </View>
          {suggested ? (
            <View style={[styles.chip, painterCardStyle('l1', scheme), { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }]} testID="food-region-chip">
              <Text style={[font(700, 15), styles.flex]}>Show {suggested.foods} foods first?</Text>
              <Pressable onPress={() => void answerChip(true)} accessibilityRole="button" accessibilityLabel={`Yes, show ${suggested.foods} foods first`} testID="food-region-yes" style={({ pressed }) => [styles.chipYes, { backgroundColor: palette.primary }, pressed && { opacity: pressedOpacity }]}>
                <Text style={[font(800, 15), { color: palette.onPrimary }]}>Yes</Text>
              </Pressable>
              <Pressable onPress={() => void answerChip(false)} accessibilityRole="button" accessibilityLabel="Not now" testID="food-region-no" style={({ pressed }) => [styles.chipNo, pressed && { opacity: pressedOpacity }]}>
                <Text style={font(700, 15)}>Not now</Text>
              </Pressable>
            </View>
          ) : null}
          {chipError ? (
            <ErrorText testID="food-region-save-error" code="form_save_failed" />
          ) : null}
          <View style={styles.createRow}>
            <FoodPill title="+ Create a food" label="Create a food" testID="food-create" onPress={() => router.push({ pathname: '/food/custom', params: day })} />
          </View>
          {listError ? (
            <ErrorText testID="food-list-error" code="food_list_failed">
              {listError}
            </ErrorText>
          ) : null}

          {added ? (
            <View style={[styles.quiet, styles.bar, inv.bar]} testID="food-quick-added">
              <Text style={[font(700, 14), styles.flex, inv.text]} accessibilityLiveRegion="polite">
                {added.text}
              </Text>
              <Pressable onPress={() => void undoAdd()} accessibilityRole="button" accessibilityLabel="Undo" testID="food-quick-undo" hitSlop={8} style={({ pressed }) => [styles.retry, inv.button, { borderRadius: 22 }, pressed && { opacity: pressedOpacity }]}>
                <Text style={[font(800, 14), inv.buttonText]}>Undo</Text>
              </Pressable>
            </View>
          ) : null}
          {addError ? (
            <ErrorText testID="food-quick-add-error" code="food_add_failed">
              {addError}
            </ErrorText>
          ) : null}
          {show.chips ? (
            <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Show">
              {FOOD_LIST_CHIPS.map((c) => (
                <FoodChip key={c.key} label={c.label} selected={list === c.key} testID={`food-list-${c.key}`} onPress={() => setList(c.key)} />
              ))}
            </View>
          ) : null}
          {show.favs && matchFavs.length > 0 ? <Section title={searching ? 'Favourite matches' : 'Favourites'}>{matchFavs.map((f) => <Row key={f.versionId} testID={`food-fav-${f.snapshot.name}`} name={f.snapshot.name} meta={f.snapshot.brand} line={macroLine(f.snapshot.per100g.kcal, f.snapshot.per100g.protein, f.snapshot.per100g.carbs, f.snapshot.per100g.fat)} onPress={() => open(f)} onAdd={!picking && recentQuickAdd(f, '') ? () => openBox(f, recentQuickAdd(f, '')) : undefined} adding={addingId === f.versionId} />)}</Section> : null}
          {show.recent && matchRecent.length > 0 ? <Section title={searching ? 'Recent matches' : matchFavs.length > 0 ? 'Recent' : null}>{matchRecent.map((f) => <Row key={f.versionId} testID={`food-recent-${f.snapshot.name}`} name={f.snapshot.name} meta={f.snapshot.brand} line={macroLine(f.snapshot.per100g.kcal, f.snapshot.per100g.protein, f.snapshot.per100g.carbs, f.snapshot.per100g.fat)} onPress={() => open(f)} onAdd={!picking && recentQuickAdd(f, '') ? () => openBox(f, recentQuickAdd(f, '')) : undefined} adding={addingId === f.versionId} />)}</Section> : null}
          {show.mine && matchMine.length > 0 ? <Section title={searching ? 'My foods' : null}>{matchMine.map((f) => <Row key={f.versionId} testID={`food-mine-${f.snapshot.name}`} name={f.snapshot.name} meta={[f.snapshot.brand, customFoodLabel(f, me)].filter(Boolean).join(' · ') || null} line={macroLine(f.snapshot.per100g.kcal, f.snapshot.per100g.protein, f.snapshot.per100g.carbs, f.snapshot.per100g.fat)} onPress={() => open(f)} onAdd={!picking && myFoodQuickAdd(f, logged, '') ? () => openBox(f, myFoodQuickAdd(f, logged, '')) : undefined} addLabel={`Add ${f.snapshot.name}`} adding={addingId === f.versionId} />)}</Section> : null}

          {searching ? (
            <View style={styles.section}>
              <FoodGroup>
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
                    onPress={() => router.push({ pathname: '/food/detail', params: { fdcId: m.hit!.fdcId, ...openParams } })}
                  />
                ),
              )}
              </FoodGroup>
              {state === 'error' ? (
                <View style={styles.quiet} testID="food-search-error">
                  <Text style={[font(500, 14), foodText.muted, styles.flex]} accessibilityLiveRegion="polite">
                    {merged.length > 0 ? "Couldn't load more foods." : (searchError ?? "Couldn't search foods.")}
                  </Text>
                  <Pressable onPress={() => retry()} accessibilityRole="button" accessibilityLabel="Retry" testID="food-search-retry" hitSlop={8} style={({ pressed }) => [styles.retry, pressed && { opacity: pressedOpacity }]}>
                    <Text style={font(700, 14)}>Retry</Text>
                  </Pressable>
                </View>
              ) : state === 'searching' ? (
                <View style={styles.more} testID="food-search-loading" accessibilityRole="progressbar" accessibilityLabel="Searching more">
                  <View style={styles.flex}>
                    <FoodSkeleton rows={1} />
                  </View>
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
          ) : loaded && foodListEmpty(list, { favs: matchFavs.length, recent: matchRecent.length, mine: matchMine.length }) && !listError ? (
            <Text style={[font(500, 15), foodText.muted, styles.state]} testID={`food-empty-${list}`}>
              {FOOD_LIST_EMPTY[list]}
            </Text>
          ) : !loaded ? (
            <View style={[styles.state, styles.fullWidth]} testID="food-lists-loading">
              <FoodSkeleton rows={4} />
            </View>
          ) : null}
        </View>
      </ScrollView>
      <ServingSheet
        target={box}
        mealWord={boxMeal}
        dayWord={recentDayLabel(quickAddDay(params.day, getFoodTarget()?.day, localToday(), (d) => IsoDateSchema.safeParse(d).success), localToday()).replace(/^./, (c) => c.toUpperCase())}
        busy={addingId !== null}
        error={addError}
        onClose={() => {
          // Stays open while adding, so a failed add is always seen.
          if (quickBusy.current) return;
          setBox(null);
          setAddError(null);
        }}
        onAddFood={(item) => box?.food && void quickAdd(box.food, item)}
        onAddMeal={() => undefined}
        onRetry={() => undefined}
        onOneByOne={() => undefined}
      />
    </SafeAreaView>
  );
}

// No title when the chip above already names the list.
function Section({ title, children }: { title: string | null; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      {title ? <FoodSectionLabel>{title}</FoodSectionLabel> : null}
      <FoodGroup>{children}</FoodGroup>
    </View>
  );
}

function Row({ name, meta, line, onPress, onAdd, addLabel, adding, testID }: { name: string; meta: string | null; line: string; onPress: () => void; onAdd?: () => void; addLabel?: string; adding?: boolean; testID: string }) {
  return (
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
        {onAdd ? <FoodPlusButton onPress={onAdd} disabled={adding} busy={adding} label={addLabel ?? `Add ${name} again`} testID={`${testID}-add`} /> : null}
      </View>

  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  scroll: { paddingTop: 16, paddingBottom: 96 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', paddingHorizontal: 16, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  fullWidth: { alignSelf: 'stretch', alignItems: 'stretch' },
  // The search box carries the brand colour (owner round 2: it was barely noticeable).
  search: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, borderRadius: 16, borderWidth: 2, borderColor: palette.primary, backgroundColor: inputFill },
  searchInput: { minHeight: 48 },
  scan: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 4 },
  createRow: { alignSelf: 'flex-start' },
  // Same row as the main Add food tabs (add.tsx `chips`); the column's 10 gap stands in for its marginTop.
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  section: { gap: 6, marginTop: 8 },
  row: { minHeight: 56, paddingVertical: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
  state: { paddingVertical: 24, alignItems: 'center', gap: 12 },
  quiet: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  bar: { borderRadius: 16, paddingLeft: 16, paddingRight: 8 },
  retry: { minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  more: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10 },
  chip: {},
  chipYes: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  chipNo: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: palette.divider, alignItems: 'center', justifyContent: 'center' },
});
