import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  compactMacroLine,
  formatMacro,
  MACRO_KEYS,
  MACRO_NAMES,
  MEAL_NAME_MAX,
  localToday,
  mealProblems,
  mealSearchItems,
  parseMacroInput,
  mealSearchMeta,
  recentAndFrequentMeals,
  regionServingHint,
  titleCaseIfShouting,
  searchMeals,
  type LoggableFood,
  type MacroKey,
  type MealMacros,
  type MealSearchItem,
} from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { BarcodeIcon, CameraIcon, SearchIcon } from '@/components/food/icons';
import { MealThumb } from '@/components/food/meal-thumb';
import { UndoToast } from '@/components/food/undo-toast';
import { Segmented } from '@/components/progress/parts';
import { WhenChips } from '@/components/food/when-picker';
import { ErrorText } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { coachMealPhotoUrls } from '@/lib/coach-meals-api';
import { PhotoError } from '@/lib/compress-photo';
import type { ShownError } from '@/lib/error-shown';
import { mealPhotoUrls } from '@/lib/food-api';
import { fetchFavouriteFoods, fetchMyFoods, fetchRecentFoods } from '@/lib/food-items-api';
import { inlineFoodRows } from '@/lib/food-search-flow';
import { useFoodRegions } from '@/lib/use-food-regions';
import { useFoodSearch } from '@/lib/use-food-search';
import { setPickedFood } from '@/lib/food-pick';
import { matchingRecentFoods } from '@/lib/food-logic';
import { setFoodTarget, targetForWhen } from '@/lib/food-target';
import { useSession } from '@/lib/session';
import { assignedMeals, kcalLabel, loggedMeals, LOG_TABS, mealSlot, recipeRowMeta, SAVED_KINDS, savedRecipes, type LogTab, type SavedKind } from '@/lib/log-meal-logic';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { useRecipes } from '@/lib/use-recipes';
import { addStartWhen, copyItem, copyLabel, logNowLabel, mealsToCopy, savedTime, whenNow, whenParams, type When } from '@/lib/food-logic';
import type { MealRecord } from '@/lib/food-queue';
import { prefillParams } from '@/lib/meal-prefill';
import { photoParams, pickMealPhoto } from '@/lib/pick-meal-photo';
import { useFood } from '@/lib/use-food';
import { contentMaxWidth, inputFill, palette, pressedOpacity } from '@/theme/theme';

type Undo = { id: number; message: string; meals: MealRecord[] };

/**
 * Add a meal (a sheet over Food): when it was eaten ("Lunch · Today ▾", a meal and a day),
 * smart search of the client's and the coach's meals, "Copy yesterday's lunch", New meal, a photo, and Recent &
 * frequent. Tapping a row opens the meal form filled in to check first; its + logs it at once with an Undo bar.
 */
export default function AddMealScreen() {
  const router = useRouter();
  const food = useFood();
  const { session, workspace } = useSession();
  const params = useLocalSearchParams<{ day?: string; meal?: string }>();
  const [today] = useState(() => localToday());
  // An untouched time on today follows the clock (a + logs at the moment it is tapped); a meal card's + preselects its meal.
  const [picked, setPicked] = useState<When | null>(() => addStartWhen(params, today));
  const when = picked ?? whenNow();
  const [query, setQuery] = useState('');
  // Log meal's four tabs; Search (the old Add a meal) opens first.
  const [tab, setTab] = useState<LogTab>('search');
  const [savedKind, setSavedKind] = useState<SavedKind>('meals');
  const [savedQuery, setSavedQuery] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualText, setManualText] = useState<Record<MacroKey, string>>({ calories: '', protein: '', carbs: '', fat: '' });
  const [manualProblems, setManualProblems] = useState<string[]>([]);
  const recipesState = useRecipes();
  const [undo, setUndo] = useState<Undo | null>(null);
  const [error, setError] = useState<ShownError | null>(null);
  const [busy, setBusy] = useState(false);
  // One log at a time: a second tap while one is being queued is ignored (no double log).
  const logging = useRef(false);
  const [isLogging, setIsLogging] = useState(false);
  const undoId = useRef(0);
  const [ownUrls, setOwnUrls] = useState<Record<string, string>>({});
  const [coachUrls, setCoachUrls] = useState<Record<string, string>>({});

  const items = useMemo(() => (food ? mealSearchItems(food.history, food.coachMeals, today) : []), [food, today]);
  const recent = useMemo(() => (food ? recentAndFrequentMeals(food.history, food.coachMeals, today) : []), [food, today]);
  const searching = query.trim() !== '';
  const list = useMemo(() => (searching ? searchMeals(items, query) : recent), [searching, items, query, recent]);
  const assigned = useMemo(() => assignedMeals(items), [items]);
  const logged = useMemo(() => loggedMeals(items, savedQuery), [items, savedQuery]);
  const savedRecipeRows = useMemo(() => savedRecipes(recipesState.recipes, savedQuery), [recipesState.recipes, savedQuery]);
  // The client's own foods (favourites, recents, their custom foods): they match the typed name before any lookup.
  const [ownFoods, setOwnFoods] = useState<LoggableFood[]>([]);
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  useFocusEffect(
    useCallback(() => {
      if (!me || !workspaceId) return;
      let alive = true;
      // Each list fails on its own: this is only a shortcut, the food search below still works.
      void Promise.all([fetchFavouriteFoods(me).catch(() => []), fetchRecentFoods(me, workspaceId).catch(() => []), fetchMyFoods(workspaceId).catch(() => [])]).then(([fav, rec, mine]) => {
        if (!alive) return;
        const seen = new Set<string>();
        // One row per food (favourites win), whichever saved version a list holds.
        const idOf = (f: LoggableFood) => ('dbFoodId' in f ? String(f.dbFoodId) : f.versionId);
        setOwnFoods([...fav, ...rec, ...mine].filter((f) => !seen.has(idOf(f)) && !!seen.add(idOf(f))));
      });
      return () => {
        alive = false;
      };
    }, [me, workspaceId]),
  );
  // The meal and day chosen here follow the food to its detail screen; gone when this sheet closes.
  useEffect(() => () => setFoodTarget(null), []);
  const term = query.trim();
  const { regions } = useFoodRegions(me);
  // Typing shows foods inline, no tap needed: the same local-first search as Add food, started after a pause (min 2 characters).
  const foodSearch = useFoodSearch(term, regions, { known: 300, unknown: 450 });
  const foodRows = useMemo(
    // Own foods match from the first character; the regional / USDA lookups wait for 2.
    () => (term ? inlineFoodRows(term, matchingRecentFoods(ownFoods, term, 8), foodSearch.refHits ?? [], foodSearch.hits ?? []) : []),
    [term, ownFoods, foodSearch.refHits, foodSearch.hits],
  );
  const foodPhase = foodSearch.phase(foodRows.filter((r) => r.kind !== 'hit').length, foodRows.filter((r) => r.kind === 'hit').length);
  // Under 2 characters there is no lookup to wait for.
  const foodState = foodSearch.searching ? foodPhase : 'none';
  const copies = useMemo(() => (food ? mealsToCopy(food.history, when) : []), [food, when]);

  // Thumbnails for the rows shown (own photos and the coach's live in different buckets).
  const shownRows = tab === 'assigned' ? assigned : tab === 'saved' && savedKind === 'meals' ? logged : list;
  const missingOwn = shownRows.flatMap((m) => (m.source === 'own' && m.thumbPath && !ownUrls[m.thumbPath] ? [m.thumbPath] : [])).join('|');
  const missingCoach = shownRows.flatMap((m) => (m.source === 'coach' && m.thumbPath && !coachUrls[m.thumbPath] ? [m.thumbPath] : [])).join('|');
  useEffect(() => {
    if (!missingOwn) return;
    let alive = true;
    void mealPhotoUrls(missingOwn.split('|')).then((u) => alive && setOwnUrls((p) => ({ ...p, ...u })));
    return () => {
      alive = false;
    };
  }, [missingOwn]);
  useEffect(() => {
    if (!missingCoach) return;
    let alive = true;
    void coachMealPhotoUrls(missingCoach.split('|')).then((u) => alive && setCoachUrls((p) => ({ ...p, ...u })));
    return () => {
      alive = false;
    };
  }, [missingCoach]);

  if (!food) return null;
  const coachTag = food.coachName ? `from ${food.coachName}` : 'from your coach';
  const formParams = () => ({ ...whenParams(when), ...(picked ? { whenTouched: '1' } : {}) });

  async function log(chosen: MealSearchItem[], message: string) {
    if (!food || logging.current) return;
    logging.current = true;
    // The Undo bar sits at the bottom: close the keyboard so it is seen.
    Keyboard.dismiss();
    setIsLogging(true);
    try {
      const meals = await food.logMeals(chosen, picked ?? undefined);
      undoId.current += 1;
      setUndo({ id: undoId.current, message, meals });
    } finally {
      logging.current = false;
      setIsLogging(false);
    }
  }

  function logOne(item: MealSearchItem) {
    const kcal = item.macros.calories;
    void log([item], `Logged ${item.name}${kcal !== null ? ` · ${formatMacro('calories', kcal)}` : ''}`);
  }

  function openFoodSearch() {
    setFoodTarget(targetForWhen(when));
    router.push({ pathname: '/food/search', params: { day: when.day } });
  }

  function openScan() {
    setFoodTarget(targetForWhen(when));
    router.push({ pathname: '/food/scan', params: { day: when.day } });
  }

  function openFood(f: LoggableFood) {
    setFoodTarget(targetForWhen(when));
    setPickedFood(f);
    router.push({ pathname: '/food/detail', params: { day: when.day } });
  }

  function openHit(fdcId: string) {
    setFoodTarget(targetForWhen(when));
    router.push({ pathname: '/food/detail', params: { fdcId, day: when.day } });
  }

  function logManual() {
    if (!food || logging.current) return;
    const macros = { calories: null, protein: null, carbs: null, fat: null } as MealMacros;
    const errors: string[] = [];
    for (const k of MACRO_KEYS) {
      const r = parseMacroInput(k, manualText[k]);
      if ('error' in r) errors.push(r.error);
      else macros[k] = r.value;
    }
    const all = [...errors, ...mealProblems({ macros, hasPhoto: false, name: manualName, note: '' })];
    setManualProblems(all);
    if (all.length > 0) return;
    logging.current = true;
    Keyboard.dismiss();
    setIsLogging(true);
    const touched = picked !== null;
    const name = manualName.trim();
    void food
      .save(null, { ...savedTime({ isNew: true, touched, day: when.day, minutes: when.minutes, openedOn: today }), name, note: '', macros, coachMealId: null }, { kind: 'none' })
      .then(() => {
        setManualName('');
        setManualText({ calories: '', protein: '', carbs: '', fat: '' });
        router.back();
      })
      .finally(() => {
        logging.current = false;
        setIsLogging(false);
      });
  }

  function copy() {
    const n = copies.length;
    const first = copies[0];
    void log(copies.map(copyItem), n === 1 && first?.name ? `Logged ${first.name.trim()}` : `Logged ${n} meals`);
  }

  function undoLast() {
    if (!food || !undo) return;
    for (const m of undo.meals) void food.remove(m);
    setUndo(null);
  }

  function askPhoto() {
    Alert.alert('Add a photo', undefined, [
      { text: 'Take photo', onPress: () => void addPhoto('camera') },
      { text: 'Choose photo', onPress: () => void addPhoto('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function addPhoto(source: 'camera' | 'library') {
    setError(null);
    setBusy(true);
    try {
      const p = await pickMealPhoto(source);
      if (p) router.push({ pathname: '/food/meal', params: { ...formParams(), ...photoParams(p) } });
    } catch (e) {
      setError(e instanceof PhotoError ? { code: 'photo_unusable', text: e.message } : { code: 'photo_prepare_failed' });
    } finally {
      setBusy(false);
    }
  }

  // One meal row of Assigned / Saved: the meal word (if any), the name and its kcal (never a date), + logs it, the row opens it to check first.
  function renderMealRow(m: MealSearchItem, meta: string, slot: string | null) {
    const uri = m.thumbPath ? (m.source === 'coach' ? coachUrls[m.thumbPath] : ownUrls[m.thumbPath]) : undefined;
    return (
      <Fragment key={m.key}>
        <View style={styles.row}>
          <Pressable
            onPress={() => router.push({ pathname: '/food/meal', params: { ...prefillParams(m), ...formParams() } })}
            accessibilityRole="button"
            accessibilityLabel={`${m.name}, ${meta}`}
            accessibilityHint="Opens it to check or change before saving"
            testID={`meal-use-${m.name}`}
            style={({ pressed }) => [styles.rowMain, pressed && { opacity: pressedOpacity }]}
          >
            <MealThumb uri={uri} />
            <View style={styles.flex}>
              {slot ? <Text style={[foodText.overline]}>{slot}</Text> : null}
              <Text style={font(700, 16)}>{m.name}</Text>
              {meta ? <Text style={[font(500, 13), foodText.muted, styles.numbers]}>{meta}</Text> : null}
            </View>
          </Pressable>
          <Pressable
            onPress={() => logOne(m)}
            disabled={isLogging}
            accessibilityRole="button"
            accessibilityLabel={logNowLabel(m.name, when, today)}
            accessibilityState={{ disabled: isLogging }}
            testID={`meal-log-${m.name}`}
            ph-label="log_meal_one_tap"
            style={({ pressed }) => [styles.plus, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={font(800, 22)}>+</Text>
          </Pressable>
        </View>
        <View style={[styles.divider, styles.rowDivider]} />
      </Fragment>
    );
  }

  return (
    // iOS shows this as a page sheet below the status bar; Android's modal is full screen, so it keeps the top inset
    // too (the Android emulator check, 1 Dec 2026: the title sat under the status bar).
    <SafeAreaView style={styles.fill} edges={Platform.OS === 'android' ? ['top', 'left', 'right', 'bottom'] : ['left', 'right', 'bottom']}>
      <ScrollView style={styles.fill} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <View style={styles.head}>
            <Text style={[foodText.title, styles.sheetTitle, styles.flex]} accessibilityRole="header">
              Log meal
            </Text>
            <CloseButton testID="add-meal-close" onPress={() => router.back()} />
          </View>

          <WhenChips when={when} today={today} onChange={setPicked} testID="add-meal-when" />

          <View style={styles.tabs}>
            <Segmented options={LOG_TABS} value={tab} onChange={setTab} label="Log meal" testIDPrefix="add-tab" kit />
          </View>

          {tab === 'search' ? (
            <>
          <View style={styles.search}>
            <SearchIcon />
            <FoodInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search meals"
              accessibilityLabel="Search meals"
              testID="meal-search"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              wrapStyle={styles.flex}
              style={[font(500, 16), styles.searchInput]}
            />
          </View>

          <View style={styles.actions}>
            {copies.length > 0 ? (
              <Pill title={copyLabel(when, today)} testID="add-meal-copy" ph="log_meal_copy_yesterday" disabled={isLogging} onPress={copy} />
            ) : null}
            <Pill title="Add food" testID="add-meal-food" ph="log_add_food" onPress={() => openFoodSearch()} />
            <Pill title="New meal" testID="add-meal-new" ph="log_add_meal" onPress={() => router.push({ pathname: '/food/meal', params: formParams() })} />
            <Pressable
              onPress={openScan}
              accessibilityRole="button"
              accessibilityLabel="Scan a barcode to add food"
              testID="add-meal-scan"
              ph-label="log_scan_barcode"
              style={({ pressed }) => [styles.pill, styles.photo, pressed && { opacity: pressedOpacity }]}
            >
              <BarcodeIcon />
              <Text style={font(700, 15)}>Scan</Text>
            </Pressable>
            <Pressable
              onPress={askPhoto}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Add a meal from a photo"
              accessibilityState={{ disabled: busy }}
              testID="add-meal-photo"
              ph-label="log_add_meal_photo"
              style={({ pressed }) => [styles.pill, styles.photo, (pressed || busy) && { opacity: pressedOpacity }]}
            >
              <CameraIcon />
              {/* A word next to the camera, so it reads as "add from a photo" (b11 review). */}
              <Text style={font(700, 15)}>Photo</Text>
            </Pressable>
          </View>
          {error ? <ErrorText testID="add-meal-error" code={error.code}>{error.text}</ErrorText> : null}

          <Text style={[foodText.overline, styles.heading]} accessibilityRole="header">
            {searching ? 'Matches' : 'Recent & frequent'}
          </Text>
            </>
          ) : null}
        </View>

        {tab !== 'search' ? <View style={[styles.column, styles.list]}>
          {tab === 'assigned' ? (
            <>
              <Text style={[foodText.overline, styles.heading, styles.pad]} accessibilityRole="header">
                Assigned by your coach
              </Text>
              <View style={styles.divider} />
              {assigned.length === 0 ? (
                <View style={styles.emptyBox} testID="add-assigned-empty">
                  <Text style={font(800, 16)}>Nothing assigned yet</Text>
                  <Text style={[font(500, 14), foodText.muted]}>Meals your coach sets for you show up here. You can search for a food or use Manual.</Text>
                  <View style={styles.actions}>
                    <Pill title="Search" testID="add-assigned-search" ph="log_assigned_search" onPress={() => setTab('search')} />
                    <Pill title="Manual" testID="add-assigned-manual" ph="log_assigned_manual" onPress={() => setTab('manual')} />
                  </View>
                </View>
              ) : (
                assigned.map((m) => renderMealRow(m, [kcalLabel(m), coachTag].filter(Boolean).join(' · '), null))
              )}
              {assigned.length > 0 ? <Text style={[font(500, 13), foodText.muted, styles.pad, styles.hint]}>Tap + to log it as eaten</Text> : null}
            </>
          ) : null}

          {tab === 'manual' ? (
            <View style={[styles.pad, styles.manual]} testID="add-manual">
              <View style={styles.field}>
                <Text style={font(700, 15)}>Meal name</Text>
                <FoodInput
                  testID="add-manual-name"
                  accessibilityLabel="Meal name"
                  value={manualName}
                  onChangeText={setManualName}
                  maxLength={MEAL_NAME_MAX}
                  placeholder="e.g. Chicken rice bowl"
                  style={[font(500, 17), styles.input]}
                />
              </View>
              <Text style={font(700, 15)}>Nutrition</Text>
              <View style={styles.grid}>
                {MACRO_KEYS.map((k) => (
                  <View key={k} style={[styles.field, styles.cell]}>
                    <Text style={[font(500, 13), foodText.muted]}>{MACRO_NAMES[k]}</Text>
                    <View style={[styles.input, styles.unitBox]}>
                      <FoodInput
                        testID={`add-manual-${k}`}
                        accessibilityLabel={`${MACRO_NAMES[k]} in ${k === 'calories' ? 'kcal' : 'grams'}`}
                        value={manualText[k]}
                        onChangeText={(v) => {
                          setManualText((t) => ({ ...t, [k]: v }));
                          if (manualProblems.length > 0) setManualProblems([]);
                        }}
                        {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
                        placeholder="0"
                        wrapStyle={styles.flex}
                        style={[font(800, 18), styles.number]}
                      />
                      <Text style={[font(700, 14), foodText.muted]}>{k === 'calories' ? 'kcal' : 'g'}</Text>
                    </View>
                  </View>
                ))}
              </View>
              {manualProblems.map((p) => (
                <ErrorText key={p} testID="add-manual-problem" code="meal_details_invalid">
                  {p}
                </ErrorText>
              ))}
              <Pressable
                onPress={logManual}
                disabled={isLogging}
                accessibilityRole="button"
                accessibilityLabel="Log meal"
                accessibilityState={{ disabled: isLogging, busy: isLogging }}
                testID="add-manual-log"
                ph-label="log_meal_manual"
                style={({ pressed }) => [styles.logButton, (pressed || isLogging) && { opacity: pressedOpacity }]}
              >
                <Text style={[font(800, 17), styles.onPrimary]}>{isLogging ? 'Logging…' : 'Log meal'}</Text>
              </Pressable>
            </View>
          ) : null}

          {tab === 'saved' ? (
            <>
              <View style={styles.pad}>
                <Segmented options={SAVED_KINDS} value={savedKind} onChange={setSavedKind} label="Saved" testIDPrefix="add-saved" kit />
                <View style={[styles.search, styles.savedSearch]}>
                  <SearchIcon />
                  <FoodInput
                    value={savedQuery}
                    onChangeText={setSavedQuery}
                    placeholder="Search saved"
                    accessibilityLabel="Search saved"
                    testID="add-saved-search"
                    autoCorrect={false}
                    autoCapitalize="none"
                    returnKeyType="search"
                    wrapStyle={styles.flex}
                    style={[font(500, 16), styles.searchInput]}
                  />
                </View>
              </View>
              <View style={styles.divider} />
              {savedKind === 'meals' ? (
                logged.length === 0 ? (
                  <View style={styles.emptyBox} testID="add-saved-meals-empty">
                    <Text style={font(800, 16)}>{savedQuery.trim() ? 'No saved meals match' : 'No saved meals yet'}</Text>
                    <Text style={[font(500, 14), foodText.muted]}>{savedQuery.trim() ? 'Try another name.' : 'Meals you log in Manual show up here, so you can add them again in one tap.'}</Text>
                  </View>
                ) : (
                  logged.map((m) => renderMealRow(m, kcalLabel(m) ?? '', mealSlot(m)))
                )
              ) : savedRecipeRows.length === 0 ? (
                <View style={styles.emptyBox} testID="add-saved-recipes-empty">
                  <Text style={font(800, 16)}>{savedQuery.trim() ? 'No recipes match' : 'No recipes yet'}</Text>
                  <Text style={[font(500, 14), foodText.muted]}>{savedQuery.trim() ? 'Try another name.' : 'Recipes your coach shares with you appear here.'}</Text>
                </View>
              ) : (
                savedRecipeRows.map((r) => (
                  <Fragment key={r.id}>
                    <Pressable
                      onPress={() => router.push({ pathname: '/recipes/[id]', params: { id: r.id } })}
                      accessibilityRole="button"
                      accessibilityLabel={`${r.name}, ${recipeRowMeta(r)}`}
                      accessibilityHint="Opens the recipe"
                      testID={`add-saved-recipe-${r.id}`}
                      style={({ pressed }) => [styles.foodRow, pressed && { opacity: pressedOpacity }]}
                    >
                      <Text style={font(700, 16)} numberOfLines={2}>{r.name}</Text>
                      <Text style={[font(500, 13), foodText.muted, styles.numbers]}>{recipeRowMeta(r)}</Text>
                    </Pressable>
                    <View style={[styles.divider, styles.rowDivider]} />
                  </Fragment>
                ))
              )}
            </>
          ) : null}
</View> : null}

        {tab === 'search' ? (
        <View style={[styles.column, styles.list]}>
          {/* Hairlines are 1 pt Views, not per-side border colours: iOS redraws those in the phone's theme, not the
              app's Appearance override (b13 bug: thick dark lines in Light). */}
          <View style={styles.divider} />
          {list.length === 0 && !searching ? (
            <Text style={[font(500, 15), foodText.muted, styles.empty]} testID="add-meal-none">
              No meals yet
            </Text>
          ) : list.length === 0 && foodRows.length === 0 && foodState !== 'searching' ? (
            <Text style={[font(500, 15), foodText.muted, styles.empty]} testID="meal-search-empty">
              {foodState === 'error' ? (foodSearch.searchError ?? "Couldn't search foods.") : 'No matches. Tap Add food or New meal.'}
            </Text>
          ) : (
            list.map((m) => {
              const meta = m.source === 'coach' ? [compactMacroLine(m.macros), coachTag].filter(Boolean).join(' · ') : mealSearchMeta(m, today);
              const uri = m.thumbPath ? (m.source === 'coach' ? coachUrls[m.thumbPath] : ownUrls[m.thumbPath]) : undefined;
              return (
                <Fragment key={m.key}>
                  <View style={styles.row}>
                    <Pressable
                      onPress={() => router.push({ pathname: '/food/meal', params: { ...prefillParams(m), ...formParams() } })}
                      accessibilityRole="button"
                      accessibilityLabel={`${m.name}, ${meta}`}
                      accessibilityHint="Opens it to check or change before saving"
                      testID={`meal-use-${m.name}`}
                      style={({ pressed }) => [styles.rowMain, pressed && { opacity: pressedOpacity }]}
                    >
                      <MealThumb uri={uri} />
                      <View style={styles.flex}>
                        <Text style={font(700, 16)}>{m.name}</Text>
                        <Text style={[font(500, 13), foodText.muted]}>{meta}</Text>
                      </View>
                    </Pressable>
                    <Pressable
                      onPress={() => logOne(m)}
                      disabled={isLogging}
                      accessibilityRole="button"
                      accessibilityLabel={logNowLabel(m.name, when, today)}
                      accessibilityState={{ disabled: isLogging }}
                      testID={`meal-log-${m.name}`}
                      ph-label="log_meal_one_tap"
                      style={({ pressed }) => [styles.plus, pressed && { opacity: pressedOpacity }]}
                    >
                      <Text style={font(800, 22)}>+</Text>
                    </Pressable>
                  </View>
                  <View style={[styles.divider, styles.rowDivider]} />
                </Fragment>
              );
            })
          )}
          {foodRows.map((r) => {
            const per = (kcal: number, p: number, c: number, f: number) => `${Math.round(kcal)} kcal · P ${Math.round(p)} · C ${Math.round(c)} · F ${Math.round(f)} per 100 g`;
            const row =
              r.kind === 'used'
                ? { key: r.food.versionId, id: `meal-food-${r.food.snapshot.name}`, name: r.food.snapshot.name, meta: r.food.snapshot.brand ? `${r.food.snapshot.brand} · food` : 'Food', go: () => openFood(r.food) }
                : r.kind === 'ref'
                  ? { key: r.ref.versionId, id: `meal-ref-${r.ref.snapshot.name}`, name: r.ref.snapshot.name, meta: regionServingHint(r.ref.snapshot.servings, r.ref.regions) ?? per(r.ref.snapshot.per100g.kcal, r.ref.snapshot.per100g.protein, r.ref.snapshot.per100g.carbs, r.ref.snapshot.per100g.fat), go: () => openFood(r.ref) }
                  : { key: `hit-${r.hit.fdcId}`, id: `meal-hit-${r.hit.fdcId}`, name: titleCaseIfShouting(r.hit.name), meta: r.hit.brand ? titleCaseIfShouting(r.hit.brand) : per(r.hit.kcal, r.hit.protein, r.hit.carbs, r.hit.fat), go: () => openHit(r.hit.fdcId) };
            return (
              <Fragment key={row.key}>
                <Pressable onPress={row.go} accessibilityRole="button" accessibilityLabel={`${row.name}, ${row.meta}`} testID={row.id} style={({ pressed }) => [styles.foodRow, pressed && { opacity: pressedOpacity }]}>
                  <Text style={font(700, 16)} numberOfLines={2}>{row.name}</Text>
                  <Text style={[font(500, 13), foodText.muted]} numberOfLines={1}>{row.meta}</Text>
                </Pressable>
                <View style={[styles.divider, styles.rowDivider]} />
              </Fragment>
            );
          })}
          {foodSearch.searching && foodState === 'searching' ? (
            <View style={styles.more} testID="meal-food-loading" accessibilityRole="progressbar" accessibilityLabel="Searching foods">
              <ActivityIndicator color={palette.text2} />
              <Text style={[font(500, 15), foodText.muted]} accessibilityLiveRegion="polite">{foodSearch.slow ? 'Still searching…' : 'Searching foods…'}</Text>
            </View>
          ) : null}
          {foodState === 'error' && foodRows.length > 0 ? (
            <View style={styles.more} testID="meal-food-error">
              <Text style={[font(500, 14), foodText.muted, styles.flex]} accessibilityLiveRegion="polite">Couldn't load more foods.</Text>
              <Pressable onPress={foodSearch.retry} accessibilityRole="button" accessibilityLabel="Retry" testID="meal-food-retry" hitSlop={8}>
                <Text style={font(700, 14)}>Retry</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
        ) : null}
      </ScrollView>
      <View style={[styles.column, styles.toast]} pointerEvents="box-none">
        <UndoToast id={undo?.id ?? 0} message={undo?.message ?? null} onUndo={undoLast} onHide={() => setUndo(null)} />
      </View>
    </SafeAreaView>
  );
}

function Pill({ title, onPress, testID, ph, disabled = false }: { title: string; onPress: () => void; testID: string; ph: string; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      testID={testID}
      ph-label={ph}
      style={({ pressed }) => [styles.pill, pressed && { opacity: pressedOpacity }]}
    >
      <Text style={font(700, 14)}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  scroll: { paddingTop: 16, paddingBottom: 96 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', paddingHorizontal: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  // Sheet title in the serif, a little smaller than a screen title (review, build 12).
  sheetTitle: { fontSize: 26 },
  search: {
    marginTop: 6,
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: palette.line,
    backgroundColor: inputFill,
  },
  searchInput: { minHeight: 44 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  pill: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, borderColor: palette.borderStrong, backgroundColor: palette.bg, alignItems: 'center', justifyContent: 'center' },
  photo: { flexDirection: 'row', gap: 6 },
  heading: { marginTop: 18, marginBottom: 6 },
  list: { paddingHorizontal: 0 },
  divider: { height: 1, backgroundColor: palette.divider },
  // Inset from the rows' left padding, like iOS grouped lists.
  rowDivider: { marginLeft: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingLeft: 16, paddingRight: 16 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8 },
  plus: { width: 48, height: 48, borderRadius: 24, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  empty: { padding: 16 },
  foodRow: { minHeight: 60, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8 },
  more: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14 },
  tabs: { marginTop: 10 },
  pad: { paddingHorizontal: 16 },
  hint: { marginTop: 10 },
  numbers: { fontVariant: ['lining-nums', 'tabular-nums'] },
  savedSearch: { marginTop: 10, marginBottom: 12 },
  emptyBox: { gap: 8, padding: 16, alignItems: 'flex-start' },
  manual: { gap: 12, paddingTop: 16 },
  field: { gap: 6 },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14, justifyContent: 'center' },
  unitBox: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  number: { minHeight: 44, fontVariant: ['lining-nums', 'tabular-nums'] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cell: { width: '47%', flexGrow: 1 },
  logButton: { minHeight: 52, borderRadius: 26, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  onPrimary: { color: palette.onPrimary },
  toast: { position: 'absolute', left: 0, right: 0, bottom: 30 },
});
