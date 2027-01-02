import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { IsoDateSchema, type IsoDate, foodErrorMessage, localToday, recentDayLabel, suggestedMealForDate, titleCaseIfShouting, regionServingHint, suggestFoodRegion, type LoggableFood, type HiddenItem, type LoggedItem, type ServingOption, addDays, foodLoadErrorMessage, customFoodLabel } from '@caltracker/shared';
import { sheetEdges } from '@/components/ui/sheet-edges';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { FoodChip, FoodGroup, FoodHeartButton, FoodPill, FoodSectionLabel, FoodSkeleton, FoodSmallPlusButton } from '@/components/food/food-ui';
import { BarcodeIcon, SearchIcon } from '@/components/food/icons';
import { ServingSheet, type ServingTarget } from '@/components/food/serving-sheet';
import { SwipeRemoveRow, removeAction, useSwipeRemoveHost } from '@/components/food/swipe-remove-row';
import { UndoToast } from '@/components/food/undo-toast';
import { RowSwipeContext } from '@/components/log/set-table';
import { undoBarStyle } from '@/components/ui/painter-food';
import { painterCardStyle } from '@/components/ui/painter-style';
import { ErrorText } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { tapHaptic } from '@/lib/log-notifications';
import { FoodCallError, addFoodToMeal, deleteMealItem, fetchFoodToLog, fetchLoggedFoods, fetchMealRefs, fetchMyFoods, fetchSavedPackets, findItemIdByKey, fetchRecentFoods, readScannedQuietly, type ListedFood, type NewItem } from '@/lib/food-items-api';
import { addFoodToDayWithRetry } from '@/lib/add-food-flow';
import { addKeyAt, fromRow, type QuickItem } from '@/lib/quick-add';
import { getFoodTarget } from '@/lib/food-target';
import { useFood } from '@/lib/use-food';
import { initialQuery, mergeSearchResults, quickAddDay, undoQuickAddSafely, withPacketsRead, UNDO_MS } from '@/lib/food-search-flow';
import { searchErrorText, useFoodSearch } from '@/lib/use-food-search';
import { SearchSteps } from '@/components/food/search-steps';
import { markFoodRegionAsked, useFoodRegions } from '@/lib/use-food-regions';
import { setPickedFood } from '@/lib/food-pick';
import { createFormRoute } from '@/lib/create-form';
import { DEFAULT_FOOD_LIST, FOOD_LIST_CHIPS, FOOD_LIST_EMPTY, foodListEmpty, shownFoodLists, type FoodListKey } from '@/lib/food-list-chips';
import { tidyBrand } from '@/lib/food-brand';
import { removedMessage } from '@/lib/log-meal-logic';
import { pickerLists, rowMeta, type PickerRow } from '@/lib/picker-lists';
import { readHearts, useFoodHearts } from '@/lib/use-food-hearts';
import { REMOVE_UNDO_MS, useRemovedRows } from '@/lib/use-removed-rows';
import { useSession } from '@/lib/session';
import { useTheme } from '@/theme/use-theme';
import { useLargeText } from '@/lib/use-large-text';
import { stackedFill, stackWhenLarge } from '@/lib/large-text';
import { contentMaxWidth, inputFill, palette, pressedOpacity } from '@/theme/theme';

const SEARCH_DELAY_MS = 450;
// Regional foods are searched in our own database, so they start sooner than the USDA call.
const LOCAL_DELAY_MS = 150;

const macroLine = (kcal: number, p: number, c: number, f: number) => `${Math.round(kcal)} kcal · P ${Math.round(p)} · C ${Math.round(c)} · F ${Math.round(f)} per 100 g`;

/**
 * Add food: a big search box. Typing shows the client's own matches and regional foods at once, then USDA by name is added
 * below when it arrives ("Searching more…" until then; USDA never holds back the rest). Without typing, two chips pick one list:
 * Recent (Favorites, hearted foods at the saved serving, then Recent, most recent first) or My foods (own foods and the
 * coach's pantry). Rows work as on the main Add food page: a heart, the same amount, the small +, and swipe left to Remove
 * (Recent and My foods) with Undo; a change here shows there too. Tapping a row opens its detail; "Create a food" makes a custom one. Needs a signal; offline the
 * lists say so instead of looking empty.
 */
export default function SearchFoodScreen() {
  const large = useLargeText();
  const { scheme } = useTheme();
  const inv = undoBarStyle(scheme);
  const router = useRouter();
  const insets = useSafeAreaInsets();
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

  const today = localToday();
  const [mine, setMine] = useState<(LoggableFood & { addedAt: string })[] | null>(null);
  const [recent, setRecent] = useState<ListedFood[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  // Usual amounts and when a food was last logged; empty when that read failed (the rows then show the last amount).
  const [logged, setLogged] = useState<LoggedItem[]>([]);
  const [scannedAt, setScannedAt] = useState<ReadonlyMap<string, string>>(new Map());
  const [packets, setPackets] = useState<Record<string, ServingOption>>({});
  // A heart, a Remove or its Undo that was not saved, or a food that could not be opened.
  const [rowError, setRowError] = useState<{ code: 'favourite_save_failed' | 'form_save_failed' | 'food_open_failed'; text: string } | null>(null);
  const { favs, isFav, toggle: toggleHeart, setRead: setFavsRead } = useFoodHearts(me, (text) => setRowError(text === null ? null : { code: 'favourite_save_failed', text }));
  const [removed, setRemoved] = useState<{ id: number; message: string; item: HiddenItem } | null>(null);
  const removedId = useRef(0);
  const { items: marks, ready: marksReady, marks: marksStore, remove: hideRow, putBack } = useRemovedRows(me, (item, text) => {
    setRemoved((r) => (r?.item.kind === item.kind && r.item.key === item.key ? null : r));
    setRowError({ code: 'form_save_failed', text });
  });
  const swipeRows = useSwipeRemoveHost();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const readLogged = useCallback(async () => (me && workspaceId ? fetchLoggedFoods(me, workspaceId, addDays(localToday(), -89)).catch(() => null) : null), [me, workspaceId]);
  const favsNow = useRef(favs);
  favsNow.current = favs;
  const loadLists = useCallback(() => {
    if (!me || !workspaceId) return;
    setListError(null);
    void marksStore?.load();
    // Favorites fail on their own: Recent and My foods still show.
    const favList = readHearts(me).catch((e: unknown) => {
      setListError(searchErrorText(e));
      return null;
    });
    void Promise.all([fetchMyFoods(workspaceId), fetchRecentFoods(me, workspaceId), favList, readLogged(), readScannedQuietly(me), fetchSavedPackets().catch(() => null)]).then(
      ([m, r, fv, l, sc, pk]) => {
        setMine(m);
        setRecent(r);
        setFavsRead(fv ?? favsNow.current ?? []);
        if (l) setLogged(l);
        setScannedAt(new Map(sc.map((f) => [f.dbFoodId, f.addedAt])));
        if (pk) setPackets(pk);
      },
      (e: unknown) => {
        setMine((v) => v ?? []);
        setRecent((v) => v ?? []);
        setFavsRead(favsNow.current ?? []);
        setListError(searchErrorText(e));
      },
    );
  }, [me, workspaceId, marksStore, readLogged]);
  // Again whenever the screen comes back (a food was just created).
  useFocusEffect(loadLists);

  const { regions, suggest, save: saveRegions, dismissSuggest } = useFoodRegions(me);
  const suggested = suggestFoodRegion(suggest);
  const [chipError, setChipError] = useState(false);

  const { refHits, hits, slow, retry, phase, steps, failureLine } = useFoodSearch(term, regions, { known: LOCAL_DELAY_MS, unknown: SEARCH_DELAY_MS });

  // The lists as shown: at the amounts the main page shows, without the rows removed here or there.
  const {
    favs: matchFavs,
    recent: matchRecent,
    mine: matchMine,
  } = useMemo(
    () => pickerLists({ mine: mine ?? [], recent: recent ?? [], favs: favs ?? [], isFav, marks, logged, today, scannedAt, packets, term: searching ? term : '' }),
    [mine, recent, favs, isFav, marks, logged, today, scannedAt, packets, searching, term],
  );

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
  const day: Record<string, string> = params.day ? { day: params.day } : {};
  // Picking an ingredient for my own recipe: foods open as usual, but nothing is quick-added to a meal, and the detail adds to the recipe.
  const picking = params.pick === 'recipe';
  const openParams = picking ? { ...day, pick: 'recipe' } : day;
  const open = (f: LoggableFood) => {
    setPickedFood(f);
    router.push({ pathname: '/food/detail', params: openParams });
  };
  // One list, no source headings: the regional rows, then the USDA rows, each ranked by how well the name matches.
  // A food already listed above (Favorite, Recent or My foods matches), or listed twice (a local ref row and the live/cached USDA hit for the same fdcId), shows once; the local row wins.
  // Local rows first, USDA rows added below them: a row on screen never moves when USDA answers (search steps, MJ 24 Dec).
  const merged = useMemo(() => mergeSearchResults(term, refHits ?? [], hits ?? [], [...matchFavs, ...matchRecent, ...matchMine].map((r) => r.food)), [refHits, hits, term, matchFavs, matchRecent, matchMine]);
  // One-tap "+" on a recent food: adds the serving and amount used last time to the meal chosen on Add a meal (else by the clock).
  const [added, setAdded] = useState<{ text: string; mealId: string; key: string; day: IsoDate; meal: string } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);
  const [addError, setAddError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const quickBusy = useRef(false);
  // One key per add, kept for a retry after a lost reply; cleared on success so adding it again logs it again.
  const quickKeys = useRef(new Map<string, string>());
  // "+" opens the serving box (MJ, 24 Dec), starting at the amount on the row; its button adds.
  const [box, setBox] = useState<Extract<ServingTarget, { kind: 'food' }> | null>(null);
  // A row logged at an older version of the food opens at the version adding it logs, as on the main page (an old one can
  // hold false 0s), so the numbers shown are what is added. The add's key goes by the row's food, not by a version (addKeyAt).
  const readRow = (r: PickerRow, add: NewItem) => withPacketsRead(fetchFoodToLog(add.versionId, add), r.id, Promise.resolve(packets));
  const loadErrorText = (e: unknown) => foodLoadErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal);
  const openBox = (r: PickerRow, name: string) => {
    const { add } = r;
    if (quickBusy.current || !add) return;
    Keyboard.dismiss();
    setAddError(null);
    setBox({ kind: 'food', key: r.id, name, food: r.atAmount, loadError: null, rowFoodId: r.id });
    if (r.atAmount) return;
    // A late answer only fills the box it was read for.
    const fill = (got: { food?: LoggableFood; loadError: string | null }) => mounted.current && setBox((b) => (b?.key === r.id ? { ...b, ...got } : b));
    readRow(r, add).then(
      (food) => fill({ food, loadError: null }),
      (e: unknown) => fill({ loadError: loadErrorText(e) }),
    );
  };
  const opening = useRef(false);
  const openRow = (r: PickerRow) => {
    if (r.atAmount || !r.add) return open(r.atAmount ?? r.food);
    if (opening.current) return;
    opening.current = true;
    setRowError(null);
    readRow(r, r.add)
      .then(
        (f) => mounted.current && open(f),
        (e: unknown) => mounted.current && setRowError({ code: 'food_open_failed', text: loadErrorText(e) }),
      )
      .finally(() => {
        opening.current = false;
      });
  };
  // Remove: the row goes at once, with Undo; only this list changes, never a logged day or the food.
  const removeRow = (kind: 'recent_food' | 'saved_food', r: PickerRow, name: string) => {
    const item = hideRow(kind, r.id, r.at);
    if (!item) return;
    setRowError(null);
    // One Undo at a time.
    clearTimeout(undoTimer.current);
    setAdded(null);
    removedId.current += 1;
    setRemoved({ id: removedId.current, message: removedMessage(name), item });
  };
  const boxMeal = getFoodTarget()?.meal ?? suggestedMealForDate(new Date());
  async function quickAdd(f: LoggableFood, chosen: QuickItem) {
    if (quickBusy.current || !me || !workspaceId) return;
    const target = getFoodTarget();
    // The amount is part of the key: another amount after a lost reply is another add, not a retry.
    const keyAt = addKeyAt(chosen);
    const keyId = quickKeys.current.get(keyAt) ?? randomUUID();
    quickKeys.current.set(keyAt, keyId);
    const item: NewItem = { versionId: chosen.versionId, servingLabel: chosen.servingLabel, quantity: chosen.quantity, key: keyId };
    quickBusy.current = true;
    setAddingId(f.versionId);
    setAddError(null);
    clearTimeout(undoTimer.current);
    setAdded(null);
    setRemoved(null);
    const meal = target?.meal ?? suggestedMealForDate(new Date());
    const addDay = quickAddDay(params.day, target?.day, localToday(), (d) => IsoDateSchema.safeParse(d).success);
    try {
      const mealId = await addFoodToDayWithRetry({ workspaceId, mealRefs: (d) => fetchMealRefs(me, workspaceId, d), add: addFoodToMeal }, meal, addDay, item, { isTransient: (e) => e instanceof FoodCallError && e.offline, newId: randomUUID });
      quickKeys.current.delete(keyAt);
      tapHaptic();
      setBox(null);
      setAdded({ text: `Added ${f.snapshot.name} to ${meal}.`, mealId, key: keyId, day: addDay, meal });
      clearTimeout(undoTimer.current);
      undoTimer.current = setTimeout(() => setAdded(null), UNDO_MS);
      void food?.loadDay(addDay);
      // Logging a removed food brings it back to its list.
      void readLogged().then((l) => l && mounted.current && setLogged(l));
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
    void readLogged().then((l) => l && mounted.current && setLogged(l));
    if (!r.ok) setAddError(r.text);
  }
  const loaded = mine !== null && recent !== null && favs !== null;
  // Browsing waits for what was removed, so a removed row never flashes up.
  const listsReady = loaded && marksReady;
  // The steps take the place of "Searching more…" once USDA is the only search still out (after about a second).
  // "Your foods" is ticked only when those lists were really read: after a failed read the steps stay away.
  const stepsShown = steps(loaded && listError === null);
  const state = phase((refHits?.length ?? 0) + matchFavs.length + matchRecent.length + matchMine.length, merged.filter((m) => m.hit).length);

  // One row, the same on every list here and on the main page. No `onRemove`: it does not swipe.
  const renderRow = (list: 'fav' | 'recent' | 'mine', r: PickerRow, name: string, meta: string, onRemove?: () => void) => {
    const id = `food-${list}-${r.food.snapshot.name}`;
    const { add } = r;
    const row = (
      <View key={r.id} style={styles.listRow}>
        <FoodHeartButton on={isFav(r.id)} onPress={() => void (add && toggleHeart(r.id, add.versionId, add))} disabled={!add} name={name} testID={`${id}-heart`} />
        <Pressable
          onPress={() => openRow(r)}
          accessibilityRole="button"
          accessibilityLabel={[name, meta].filter(Boolean).join(', ')}
          accessibilityHint="Opens it to choose the amount"
          testID={id}
          {...(onRemove ? removeAction(onRemove) : {})}
          style={({ pressed }) => [styles.rowMain, pressed && { opacity: pressedOpacity }]}
        >
          <View style={styles.flex}>
            <Text style={font(700, 16)} numberOfLines={2} maxFontSizeMultiplier={1.3}>{name}</Text>
            {meta ? <Text style={[font(500, 13), foodText.muted, styles.numbers]} maxFontSizeMultiplier={1.3}>{meta}</Text> : null}
          </View>
        </Pressable>
        {/* Picking for a recipe: nothing is added to a meal from here. */}
        {add && !picking ? <FoodSmallPlusButton onPress={() => openBox(r, name)} disabled={addingId !== null} busy={addingId === add.versionId} label={`Add ${name} to ${boxMeal}`} testID={`${id}-add`} /> : null}
      </View>
    );
    return onRemove ? (
      <SwipeRemoveRow key={r.id} name={name} onRemove={onRemove} testID={`${id}-swipe`}>
        {row}
      </SwipeRemoveRow>
    ) : (
      row
    );
  };
  // Typing finds removed foods again, so its rows do not swipe.
  const swipes = (kind: 'recent_food' | 'saved_food', r: PickerRow, name: string) => (searching ? undefined : () => removeRow(kind, r, name));
  const showRows = searching || listsReady;

  // A search that failed, with Retry. With foods in the card it is the card's last row (drawing 2026-12-24-search-steps, 4);
  // with none it stays under the lists.
  const failureRow = (inCard: boolean) => (
    <View style={[styles.quiet, inCard && styles.quietInCard, stackWhenLarge(large)]} testID="food-search-error">
      <Text style={[font(500, 14), foodText.muted, styles.flex, stackedFill(large)]} accessibilityLiveRegion="polite">
        {failureLine(merged.length + matchFavs.length + matchRecent.length + matchMine.length > 0)}
      </Text>
      <Pressable onPress={() => retry()} accessibilityRole="button" accessibilityLabel="Retry" testID="food-search-retry" hitSlop={8} style={({ pressed }) => [styles.retry, pressed && { opacity: pressedOpacity }]}>
        <Text style={font(700, 14)}>Retry</Text>
      </Pressable>
    </View>
  );

  return (
    <SafeAreaView style={styles.fill} edges={sheetEdges(Platform.OS)}>
      <RowSwipeContext.Provider value={swipeRows.host}>
      <ScrollView onScrollBeginDrag={swipeRows.closeOpen} style={styles.fill} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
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
              onPress={() => router.push({ pathname: '/food/scan', params: openParams })}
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
            {/* A recipe's ingredient picker keeps the food form (it adds the food to the recipe); otherwise the one Create form. */}
            <FoodPill
              title="+ Create a food"
              label="Create a food"
              testID="food-create"
              onPress={() => (picking ? router.push({ pathname: '/food/custom', params: openParams }) : router.push(createFormRoute(day)))}
            />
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
          {rowError ? (
            <ErrorText testID="food-row-error" code={rowError.code}>
              {rowError.text}
            </ErrorText>
          ) : null}
          {show.favs && showRows && matchFavs.length > 0 ? (
            <Section title={searching ? 'Favorite matches' : 'Favorites'}>{matchFavs.map((r) => renderRow('fav', r, r.food.snapshot.name, rowMeta(tidyBrand(r.food.snapshot.brand), r.amount)))}</Section>
          ) : null}
          {show.recent && showRows && matchRecent.length > 0 ? (
            <Section title={searching ? 'Recent matches' : matchFavs.length > 0 ? 'Recent' : null}>
              {matchRecent.map((r) => renderRow('recent', r, r.food.snapshot.name, rowMeta(tidyBrand(r.food.snapshot.brand), r.amount), swipes('recent_food', r, r.food.snapshot.name)))}
            </Section>
          ) : null}
          {show.mine && showRows && matchMine.length > 0 ? (
            <Section title={searching ? 'My foods' : null}>
              {matchMine.map((r) => {
                const name = titleCaseIfShouting(r.food.snapshot.name);
                return renderRow('mine', r, name, rowMeta(tidyBrand(r.food.snapshot.brand), customFoodLabel(r.food, me), r.amount), swipes('saved_food', r, name));
              })}
            </Section>
          ) : null}

          {searching ? (
            <View style={styles.section}>
              <FoodGroup insetRight>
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
              {state === 'searching' && stepsShown ? <SearchSteps noLineAbove testID="food-search-steps" /> : null}
              {state === 'error' && merged.length > 0 ? failureRow(true) : null}
              </FoodGroup>
              {state === 'error' ? (merged.length > 0 ? null : failureRow(false)) : state === 'searching' && stepsShown ? null : state === 'searching' ? (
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
          ) : listsReady && foodListEmpty(list, { favs: matchFavs.length, recent: matchRecent.length, mine: matchMine.length }) && !listError ? (
            <Text style={[font(500, 15), foodText.muted, styles.state]} testID={`food-empty-${list}`}>
              {FOOD_LIST_EMPTY[list]}
            </Text>
          ) : !listsReady ? (
            <View style={[styles.state, styles.fullWidth]} testID="food-lists-loading">
              <FoodSkeleton rows={4} />
            </View>
          ) : null}
        </View>
      </ScrollView>
      </RowSwipeContext.Provider>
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
        onAddFood={(item) => box?.food && void quickAdd(box.food, fromRow(item, box.rowFoodId))}
        onAddMeal={() => undefined}
        onRetry={() => {
          const r = matchRecent.find((x) => x.id === box?.key);
          if (r && box) openBox(r, box.name);
        }}
        onOneByOne={() => undefined}
      />
      <View style={[styles.column, styles.toast, { bottom: 24 + insets.bottom }]} pointerEvents="box-none">
        <UndoToast
          id={removed?.id ?? 0}
          message={removed?.message ?? null}
          onUndo={() => {
            if (removed) putBack(removed.item);
            setRemoved(null);
          }}
          onHide={() => setRemoved(null)}
          durationMs={REMOVE_UNDO_MS}
        />
      </View>
    </SafeAreaView>
  );
}

// No title when the chip above already names the list.
function Section({ title, children }: { title: string | null; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      {title ? <FoodSectionLabel>{title}</FoodSectionLabel> : null}
      <FoodGroup insetRight clip>
        {children}
      </FoodGroup>
    </View>
  );
}

// A food from the search below the lists: nothing of the person's own yet, so no heart, amount or +.
function Row({ name, meta, line, onPress, testID }: { name: string; meta: string | null; line: string; onPress: () => void; testID: string }) {
  return (
    <View style={styles.row}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={[name, meta, line].filter(Boolean).join(', ')} testID={testID} style={({ pressed }) => [styles.flex, pressed && { opacity: pressedOpacity }]}>
        <Text style={font(700, 16)} numberOfLines={2}>
          {name}
        </Text>
        {meta ? <Text style={[font(500, 13), foodText.muted]}>{meta}</Text> : null}
        <Text style={[font(500, 13), foodText.muted]}>{line}</Text>
      </Pressable>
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
  // The list rows, sized as on the main Add food page (add.tsx `row`, `rowMain`, `numbers`).
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingLeft: 16, paddingRight: 16 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 12 },
  numbers: { fontVariant: ['lining-nums', 'tabular-nums'] },
  toast: { position: 'absolute', left: 0, right: 0 },
  state: { paddingVertical: 24, alignItems: 'center', gap: 12 },
  quiet: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  // In the card: the words start where the food names do; Retry's own padding (12) brings its word to the same 16.
  quietInCard: { paddingLeft: 16, paddingRight: 4, paddingVertical: 2 },
  bar: { borderRadius: 16, paddingLeft: 16, paddingRight: 8 },
  retry: { minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  more: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10 },
  chip: {},
  chipYes: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  chipNo: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: palette.divider, alignItems: 'center', justifyContent: 'center' },
});
