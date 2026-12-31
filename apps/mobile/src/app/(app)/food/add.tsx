import type { ReactNode } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Alert, AppState, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import {
  LABEL_KEYS,
  addDays,
  labelNaturalSugar,
  labelProblems,
  parseLabelInput,
  typedLabel,
  type LabelFields,
  type LabelKey,
  amountLabel,
  compactMacroLine,
  foodErrorMessage,
  laterOf,
  foodLoadErrorMessage,
  hiddenIn,
  hiddenKey,
  mealsYouLogged,
  type HiddenItem,
  type HiddenKind,
  recentDayLabel,
  recentFrequentFoods,
  formatMacro,
  MACRO_KEYS,
  MACRO_NAMES,
  MEAL_NAME_MAX,
  localToday,
  mealProblems,
  mealSearchItems,
  assignedList,
  parseMacroInput,
  mealSearchMeta,
  regionServingHint,
  titleCaseIfShouting,
  type LoggableFood,
  type ServingOption,
  type MacroKey,
  type MealMacros,
  type MealSearchItem,
  type IsoDate,
  type LoggedAmount,
  type LoggedItem,
  type LoggedMealCard,
  type RecentFood,
} from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { BarcodeIcon, CameraIcon, HeartIcon, SearchIcon } from '@/components/food/icons';
import { PlusMark } from '@/components/food/meal-type-icon';
import { MealThumb } from '@/components/food/meal-thumb';
import { FoodChip, FoodGroup, FoodHeartButton, FoodPill, FoodPlusButton, FoodSmallPlusButton, FoodSectionLabel, FoodSkeleton } from '@/components/food/food-ui';
import { UndoToast } from '@/components/food/undo-toast';
import { ServingSheet, type ServingTarget } from '@/components/food/serving-sheet';
import { fetchLoggedAmounts, mealsToAsk, readKeptAmounts, sizesOfMeals } from '@/lib/meal-sizes';
import { loggedMealBox, loggedMealKeys, mealNumbersAt, pastMealBox, pastMealKeys, recipeBox, servingsText, type MealBox, type MealBoxAt, type RowSize } from '@/lib/serving-sheet';
import { FoodSortButton, FoodSortMenu, type SortMenuPlace } from '@/components/food/sort-menu';
import { SwipeRemoveRow, removeAction, useSwipeRemoveHost } from '@/components/food/swipe-remove-row';
import { RowSwipeContext } from '@/components/log/set-table';
import { groupSpace } from '@caltracker/design-tokens';
import { Segmented } from '@/components/progress/parts';
import { CreateMenu } from '@/components/food/create-menu';
import { ManualLabelFields } from '@/components/food/manual-label-fields';
import { LogWhenTitle } from '@/components/food/log-when-sheet';
import { ErrorText, TextButton } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { coachMealPhotoUrls } from '@/lib/coach-meals-api';
import { recipePhotoUrls } from '@/lib/recipes-api';
import type { RecipeItem } from '@/lib/recipes-logic';
import { PhotoError } from '@/lib/compress-photo';
import type { ShownError } from '@/lib/error-shown';
import { mealPhotoUrls } from '@/lib/food-api';
import { randomUUID } from 'expo-crypto';
import { recentFoodMeta, rowMeta } from '@/lib/picker-lists';
import { REMOVE_UNDO_MS, useRemovedRows } from '@/lib/use-removed-rows';
import { readHearts, useFoodHearts } from '@/lib/use-food-hearts';
import { FoodCallError, isRefused, addFoodToMeal, deleteMealItem, findItemIdByKey, readScannedQuietly, type ListedFood, type ScannedFood, fetchFoodToLog, versionsToLog, fetchLoggedFoods, fetchMealRefs, fetchMyFoods, fetchRecentFoods, fetchSavedPackets } from '@/lib/food-items-api';
import { tapHaptic } from '@/lib/log-notifications';
import { QuickAddTooMany, addMealFromBox, fromRow, hasTick, isUnsure, mealAddKeys, openFoodList, refreshAfterAdd, tryAddFoods, undoAdded, unsureAdds, unsureIds, withTick, withoutTick, type QuickItem, type Ticks } from '@/lib/quick-add';
import { firstListKind, foodRowsInOrder, keepOrder, latestOnly, mealListInOrder, mealRowKeys, pastMealsInOrder, SLOW_READ_MS, type RecentListKind } from '@/lib/list-order';
import { setPickedMeal, type PickedMeal } from '@/lib/logged-meal-pick';
import { inlineFoodRows } from '@/lib/food-search-flow';
import { useFoodRegions } from '@/lib/use-food-regions';
import { useFoodSearch } from '@/lib/use-food-search';
import { SearchSteps } from '@/components/food/search-steps';
import { setPickedFood } from '@/lib/food-pick';
import { matchingRecentFoods } from '@/lib/food-logic';
import { setFoodTarget, targetForWhen } from '@/lib/food-target';
import { tidyBrand } from '@/lib/food-brand';
import { takeCreatedNote } from '@/lib/food-pick';
import { favoriteMeta, lastNutrients, myFoodQuickAdd, recentQuickAdd, undoFoodsSafely, withPacketServing, withPacketsRead } from '@/lib/food-search-flow';
import { useSession } from '@/lib/session';
import { assignedMeals, savedFoodsEmptyTitle, kcalLabel, loggedMeals, LOG_CHIPS, chipTapped, recipeRowMeta, savedMealRows, SAVED_KINDS, SAVED_LIMIT, savedRecipes, savedFoodRows, searchTyped, FOOD_TAG_CHIPS, foodUses, lastLoggedByFood, removedMessage, sortSavedFoods, type FoodSort, type FoodTag, type CreateEntry, type LogTab, type SavedKind } from '@/lib/log-meal-logic';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { useRecipes } from '@/lib/use-recipes';
import { addStartWhen, copyItem, msUntilMidnight, rolledToday, copyLabel, mealsToCopy, savedTime, whenNow, whenParams, type When } from '@/lib/food-logic';
import type { MealRecord } from '@/lib/food-queue';
import { prefillParams } from '@/lib/meal-prefill';
import { photoParams, pickMealPhoto } from '@/lib/pick-meal-photo';
import { useFood } from '@/lib/use-food';
import { contentMaxWidth, inputFill, palette, pressedOpacity } from '@/theme/theme';

/** What Undo takes back: whole meals queued on the phone, or the foods just added to a meal. */
type AddedFoods = { add: string; mealId: string; keys: string[]; meal: string; day: IsoDate };
/** The bar at the bottom: a log to take back, or a row removed from a list to put back. */
type Undo = { id: number; message: string; meals: MealRecord[]; foods?: AddedFoods; hidden?: HiddenItem };
/** How long Undo stays after Remove (the logger's set delete: 8 s). */

/**
 * Add a meal (a sheet over Food): when it was eaten ("Lunch · Today ▾", a meal and a day),
 * smart search of the client's and the coach's meals, "Copy yesterday's lunch", New meal, a photo, and Recent &
 * frequent. Tapping a row opens the meal form filled in to check first; its + opens the serving box.
 * Recent & frequent (once foods were logged): single foods at their usual amount (+ adds, the row opens the amount step) and
 * Meals you logged by what is in them ("Add all N", the row opens the logged-meal picker).
 */
export default function AddMealScreen() {
  const swipeRows = useSwipeRemoveHost();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const food = useFood();
  const { session, workspace } = useSession();
  const params = useLocalSearchParams<{ day?: string; meal?: string; start?: string }>();
  // A sheet left open past midnight, or the app coming back to the front on a new day, moves "today" on (and re-renders, so
  // every handler below opens its screen with the new day).
  const [today, setToday] = useState(() => localToday());
  const [initialToday] = useState(today);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    // Every roll re-arms the timer (also when the day did not change: a clock change or a daylight-saving shift).
    const roll = () => {
      setToday((t) => rolledToday(t));
      setTick((n) => n + 1);
    };
    const sub = AppState.addEventListener('change', (s) => s === 'active' && roll());
    const timer = setTimeout(roll, msUntilMidnight());
    return () => {
      sub.remove();
      clearTimeout(timer);
    };
  }, [tick]);
  // An untouched time on today follows the clock (a + logs at the moment it is tapped); a meal card's + preselects its meal.
  const [picked, setPicked] = useState<When | null>(() => addStartWhen(params, initialToday));
  const when = picked ?? whenNow();
  const [query, setQuery] = useState('');
  // Recent (the search list) opens first; Manual (Type calories) opens from the Create menu.
  const [tab, setTab] = useState<LogTab>('search');
  const [createOpen, setCreateOpen] = useState(false);
  // "Add a meal" on the Food tab can open this sheet already on Type calories and macros.
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (params.start === 'manual') setTab('manual');
  }, []);
  const [savedKind, setSavedKind] = useState<SavedKind>('meals');
  const [savedQuery, setSavedQuery] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualText, setManualText] = useState<Record<MacroKey, string>>({ calories: '', protein: '', carbs: '', fat: '' });
  const [manualProblems, setManualProblems] = useState<string[]>([]);
  const noLabel: Record<LabelKey, string> = { sugar: '', addedSugar: '', fiber: '', satFat: '', sodium: '' };
  const [labelText, setLabelText] = useState<Record<LabelKey, string>>(noLabel);
  const [labelOpen, setLabelOpen] = useState(false);
  const recipesState = useRecipes();
  const [undo, setUndo] = useState<Undo | null>(null);
  const [error, setError] = useState<ShownError | null>(null);
  const [busy, setBusy] = useState(false);
  const [box, setBox] = useState<ServingTarget | null>(null);
  const [boxError, setBoxError] = useState<string | null>(null);
  // One log at a time: a second tap while one is being queued is ignored (no double log).
  const logging = useRef(false);
  const [isLogging, setIsLogging] = useState(false);
  const undoId = useRef(0);
  const [ownUrls, setOwnUrls] = useState<Record<string, string>>({});
  const [coachUrls, setCoachUrls] = useState<Record<string, string>>({});

  const items = useMemo(() => (food ? mealSearchItems(food.history, food.coachMeals, today) : []), [food, today]);
  // The lists keep the order they opened with (list-order.ts): what the first read after opening held, for the order only.
  const [firstItems, setFirstItems] = useState<MealSearchItem[] | null>(null);
  const searching = query.trim() !== '';
  const list = useMemo(() => mealListInOrder(items, firstItems ?? [], query), [items, firstItems, query]);
  // Assigned: the coach's Meals and the recipes shared with me, in one list.
  const assigned = useMemo(() => assignedList(assignedMeals(items), recipesState.recipes.filter((r) => r.ownerRole === 'coach')), [items, recipesState.recipes]);
  const savedRecipeRows = useMemo(() => savedRecipes(recipesState.recipes, savedQuery), [recipesState.recipes, savedQuery]);
  // The client's own foods (favourites, recents, their custom foods): they match the typed name before any lookup.
  const [ownFoods, setOwnFoods] = useState<LoggableFood[]>([]);
  // True once favorites, recent and my foods have all been read: only then is the "Your foods" search step ticked.
  const [ownRead, setOwnRead] = useState(false);
  // Favorites: the Favorites list, and which foods get a filled heart (use-food-hearts.ts, shared with Search foods).
  const hearts = useFoodHearts(session?.user.id ?? null, (text) => setError(text === null ? null : { code: 'favourite_save_failed', text }));
  const { favs, isFav, toggle: toggleHeart, setRead: setFavsRead } = hearts;
  // Saved > Foods: scanned foods (scanned_foods) and the foods I created, with the tag filter.
  const [scanned, setScanned] = useState<ScannedFood[]>([]);
  const [created, setCreated] = useState<(LoggableFood & { addedAt: string })[]>([]);
  // Under ~390pt wide the four pills are tightened (padding, gaps) so they stay on one line; text size is untouched.
  const narrow = useWindowDimensions().width < 390;
  const [foodSort, setFoodSort] = useState<FoodSort>('recent');
  const page = useRef<ComponentRef<typeof View>>(null);
  const [sortAt, setSortAt] = useState<SortMenuPlace | null>(null);
  const closeSort = useCallback(() => setSortAt(null), []);
  const [foodTag, setFoodTag] = useState<'all' | FoodTag>('all');
  const [loggedItems, setLogged] = useState<LoggedItem[] | null>(null);
  const [firstLogged, setFirstLogged] = useState<LoggedItem[] | null>(null);
  const [loggedFailed, setLoggedFailed] = useState(false);
  const [startRead] = useState(latestOnly);
  // Rows removed from a list (hidden_food_items). They only leave that list; logged days are untouched.
  const removedRows = useRemovedRows(session?.user.id ?? null, (item, text) => {
    setUndo((u) => (u?.hidden?.kind === item.kind && u.hidden.key === item.key ? null : u));
    setError({ code: 'form_save_failed', text });
  });
  const { items: hiddenMarks, ready: marksReady, marks } = removedRows;
  // The four lists wait for the marks, so a removed row never flashes up when the sheet opens.
  const logged = marksReady ? loggedItems : null;
  // Which logged meals are the same meal at another size: the kept answer first, then the database's (meal-sizes.ts).
  const [amounts, setAmounts] = useState<LoggedAmount[] | null>(null);
  const sizes = useMemo(() => sizesOfMeals(amounts, logged, food?.history ?? []), [amounts, logged, food?.history]);
  const savedMealList = useMemo(() => {
    const rows = loggedMeals(items, savedQuery, hiddenIn(hiddenMarks, 'logged_meal'), sizes, Infinity);
    return savedMealRows(keepOrder(rows, loggedMeals(firstItems ?? [], savedQuery, undefined, undefined, Infinity), mealRowKeys, { limit: SAVED_LIMIT, fresh: savedQuery.trim() !== '' ? 'ranked' : 'last' }), logged);
  }, [items, firstItems, savedQuery, logged, hiddenMarks, sizes]);
  const savedMeals = useMemo(() => savedMealList.map((r) => r.item), [savedMealList]);
  const recentFoods = useMemo(() => (logged ? foodRowsInOrder(logged, firstLogged ?? [], today, hiddenIn(hiddenMarks, 'recent_food')) : []), [logged, firstLogged, today, hiddenMarks]);
  const pastMeals = useMemo(() => (logged ? pastMealsInOrder(logged, firstLogged ?? [], today, { hidden: hiddenIn(hiddenMarks, 'past_meal'), sizes }) : []), [logged, firstLogged, today, hiddenMarks, sizes]);
  const hasLogged = useMemo(() => !!logged && (recentFrequentFoods(logged, today, { limit: 1 }).length > 0 || mealsYouLogged(logged, today, { limit: 1 }).length > 0), [logged, today]);
  // Foods logged lately replace the old meal list; a client who only types calories keeps that list.
  // (Removing every row must not bring that old list back.)
  // Chosen once per opening, after the first read; until then grey rows, so no list is swapped under the finger.
  const [listKind, setListKind] = useState<RecentListKind | null>(null);
  const [slowRead, setSlowRead] = useState(false);
  const settled = firstListKind({ read: logged !== null, failed: loggedFailed, hasLogged, slow: slowRead, hasSaved: items.some((i) => i.source === 'own'), marksReady });
  if (listKind === null && settled !== null) setListKind(settled);
  // Not before that: coach meals can arrive first, and would keep their place above the client's own.
  if (firstItems === null && listKind !== null && items.length > 0) setFirstItems(items);
  useEffect(() => {
    if (listKind !== null) return;
    const t = setTimeout(() => setSlowRead(true), SLOW_READ_MS);
    return () => clearTimeout(t);
  }, [listKind]);
  const showNew = !searching && listKind === 'foods';
  const waiting = !searching && listKind === null;
  // "Added" ticks belong to the meal and day they went to: choosing another meal or day clears them.
  const [added, setAdded] = useState<Ticks>({ at: '', rows: [] });
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const addKeys = useRef<Record<string, string>>({});
  const opening = useRef(false);
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  // Recent & frequent foods and Meals you logged (90 days of the client's own items). On failure the old meal list stays
  // and a line says so, with Retry.
  const loadLogged = useCallback(
    async (alive: () => boolean = () => true): Promise<void> => {
      if (!me || !workspaceId) return;
      setLoggedFailed(false);
      // An add and Undo can each start a read before the last one is back: an older answer must not come over a newer one.
      const newest = startRead();
      await fetchLoggedFoods(me, workspaceId, addDays(localToday(), -89)).then(
        (l) => {
          if (!alive() || !newest()) return;
          setLogged(l);
          setFirstLogged((f) => f ?? l);
        },
        () => alive() && newest() && setLoggedFailed(true),
      );
    },
    [me, workspaceId, startRead],
  );
  const retryLogged = () => {
    if (loggedItems === null) {
      setSlowRead(false);
      setListKind(null); // asked for: the list may change now
    }
    void loadLogged();
  };
  // Asked again after every read of the logged foods, so a meal just logged, edited or deleted counts.
  const ask = useMemo(() => mealsToAsk(items, loggedItems, today).join(), [items, loggedItems, today]);
  useEffect(() => {
    if (!me || !workspaceId) return;
    let on = true;
    let answered = false;
    void readKeptAmounts(me, workspaceId).then((kept) => on && !answered && kept && setAmounts((a) => a ?? kept));
    if (loggedItems !== null && ask !== '')
      void fetchLoggedAmounts(me, workspaceId, ask.split(',')).then((got) => {
        if (!on || !got) return;
        answered = true;
        setAmounts(got);
      });
    return () => {
      on = false;
    };
  }, [me, workspaceId, ask, loggedItems]);
  // A failed list read stays null/flagged (the screen says so and offers Retry, never "No favorites yet").
  // A food just created (from Create or a failed scan): a line says where it is kept.
  const [createdName, setCreatedName] = useState<string | null>(null);
  const [listsFailed, setListsFailed] = useState(false);
  const [packets, setPackets] = useState<Record<string, ServingOption>>({});
  // The same read as a promise: a box opened before it is back waits for it, so it never starts at the wrong amount.
  const packetsRead = useRef<Promise<Record<string, ServingOption>>>(Promise.resolve({}));
  const loadLists = useCallback(
    (alive: () => boolean = () => true) => {
      if (!me || !workspaceId) return;
      setListsFailed(false);
      // Each list fails on its own: this is only a shortcut, the food search below still works.
      const orNull = <T,>(p: Promise<T>) => p.catch(() => null);
      const before = packetsRead.current;
      const pkRead = fetchSavedPackets().catch(() => before);
      packetsRead.current = pkRead;
      void Promise.all([orNull(readHearts(me)), orNull(fetchRecentFoods(me, workspaceId)), orNull(fetchMyFoods(workspaceId)), readScannedQuietly(me), pkRead]).then(([fav, rec, mine, scan, pk]) => {
        if (!alive()) return;
        setScanned(scan);
        setCreated((mine ?? []).filter((f) => f.ownerId === me));
        setFavsRead(fav);
        setPackets(pk);
        setListsFailed(fav === null || mine === null);
        const seen = new Set<string>();
        // One row per food (favourites win), whichever saved version a list holds.
        const idOf = (f: LoggableFood) => ('dbFoodId' in f ? String(f.dbFoodId) : f.versionId);
        setOwnFoods([...(fav ?? []), ...(rec ?? []), ...(mine ?? [])].filter((f) => !seen.has(idOf(f)) && !!seen.add(idOf(f))));
        setOwnRead(fav !== null && rec !== null && mine !== null);
      });
    },
    [me, workspaceId],
  );
  useFocusEffect(
    useCallback(() => {
      let on = true;
      const made = takeCreatedNote();
      if (made !== null) setCreatedName(made);
      void marks?.load();
      loadLists(() => on);
      void loadLogged(() => on);
      return () => {
        on = false;
      };
    }, [marks, loadLogged, loadLists]),
  );
  // The meal and day chosen here follow the food to its detail screen; gone when this sheet closes. Late answers
  // (Recent food opening, a closed scanner) must not set it after that.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setFoodTarget(null);
    };
  }, []);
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
  // Already-copied meals (saved or still queued) drop out of the list, so the row cannot be tapped twice for duplicates.
  const copies = useMemo(() => (food ? mealsToCopy(food.history, when, food.copied) : []), [food, when]);

  // Thumbnails for the rows shown (own photos and the coach's live in different buckets).
  const shownRows = tab === 'assigned' ? assigned.flatMap((e) => (e.kind === 'meal' ? [e.item] : [])) : tab === 'saved' && savedKind === 'meals' ? savedMeals : showNew || waiting ? [] : list;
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

  const [recipeUrls, setRecipeUrls] = useState<Record<string, string>>({});
  const missingRecipe = tab === 'assigned' ? assigned.flatMap((e) => (e.kind === 'recipe' && e.item.photo && !recipeUrls[e.item.photo.thumbPath] ? [e.item.photo.thumbPath] : [])).join('|') : '';
  useEffect(() => {
    if (!missingRecipe) return;
    let alive = true;
    void recipePhotoUrls(missingRecipe.split('|')).then((u) => alive && setRecipeUrls((p) => ({ ...p, ...u })));
    return () => {
      alive = false;
    };
  }, [missingRecipe]);

  if (!food) return null;
  const coachTag = food.coachName ? `from ${food.coachName}` : 'from your coach';
  const formParams = () => ({ ...whenParams(when), ...(picked ? { whenTouched: '1' } : {}) });

  function showUndo(u: Omit<Undo, 'id'>) {
    undoId.current += 1;
    setUndo({ id: undoId.current, ...u });
  }

  async function log(chosen: MealSearchItem[], message: string, onError: (text: string) => void = (text) => setError({ code: 'meal_item_failed', text })): Promise<boolean> {
    if (!food || logging.current) return false;
    logging.current = true;
    setError(null);
    // The Undo bar sits at the bottom: close the keyboard so it is seen.
    Keyboard.dismiss();
    setIsLogging(true);
    try {
      const meals = await food.logMeals(chosen, picked ?? undefined);
      tapHaptic();
      showUndo({ message, meals });
      return true;
    } catch {
      // The phone could not queue it (storage full): say so, instead of an unhandled error and a silent miss.
      onError("Couldn't keep that on your phone. Free up some space and try again.");
      return false;
    } finally {
      logging.current = false;
      setIsLogging(false);
    }
  }

  // Every "+" opens the serving box first (MJ, 24 Dec); its button adds. Errors show in the box: it covers this screen.
  function openBox(t: ServingTarget) {
    if (logging.current) return;
    Keyboard.dismiss();
    setError(null);
    setBoxError(null);
    setBox(t);
  }
  function closeBox() {
    setBox(null);
    setBoxError(null);
  }
  // The client's own meal opens with the foods logged in it; a coach's meal, or one with typed calories, by its numbers.
  const foodsIn = (m: MealSearchItem) => (m.source === 'own' && m.lastMealId ? (logged ?? []).filter((i) => i.mealId === m.lastMealId) : []);
  const openMealBox = (m: MealSearchItem, title: string, size?: RowSize) => openBox({ kind: 'meal', box: loggedMealBox(m, title, foodsIn(m), today, size) });

  async function addMealBox(b: MealBox, at: MealBoxAt) {
    setBoxError(null);
    const meal = b.meal;
    const logged = (kcal: number | null) => `Logged ${meal?.name ?? b.title}${kcal !== null ? ` · ${formatMacro('calories', kcal)}` : ''}`;
    // A meal row works without signal: its numbers are kept on the phone and sent later. Undo either way.
    const numbers = at.servings === null ? null : mealNumbersAt(b, at.servings);
    const close = await addMealFromBox(
      {
        isUnsure: () => workspaceId !== null && isUnsure({ notes: unsureAdds, ids: unsureIds(workspaceId, target, [b.source, ...b.keys]) }),
        addFoods: () => quickAdd(b.key, [b.source, ...b.keys], at.foods, { queued: numbers !== null, ...(meal || b.recipe ? { undoMessage: logged(at.kcal) } : {}) }),
        queue: async (n) => meal !== null && (await log([{ ...meal, macros: n.macros, ...(n.label ? { label: n.label } : {}) }], logged(n.macros.calories), setBoxError)),
        refuse: () => setBoxError(foodErrorMessage(null, false)),
      },
      at,
      numbers,
    );
    if (close) closeBox();
  }

  function openFoodSearch() {
    setFoodTarget(targetForWhen(when));
    router.push({ pathname: '/food/search', params: { day: when.day } });
  }

  // One search box for the chips: Saved has its own text; typing on Assigned goes to Recent, where the search runs.
  function searchChange(v: string) {
    const next = searchTyped(tab, v);
    if (next.savedQuery !== undefined) setSavedQuery(next.savedQuery);
    if (next.query !== undefined) setQuery(next.query);
    setTab(next.tab);
  }

  function pickCreate(entry: CreateEntry) {
    setCreateOpen(false);
    if (entry === 'custom_food') {
      setFoodTarget(targetForWhen(when));
      router.push({ pathname: '/food/custom', params: { day: when.day } });
    } else if (entry === 'new_meal') router.push({ pathname: '/food/meal', params: formParams() });
    else setTab('manual');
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

  // What the serving box adds goes to the chosen meal and day, at the version it was logged at, so the kcal and serving
  // shown are what is added.
  const target = targetForWhen(when);
  const targetAt = `${target.day}|${target.meal}`;
  const isAdded = (...keys: string[]) => hasTick(added, targetAt, keys);
  const refreshLists = (day: IsoDate) => void refreshAfterAdd({ foods: () => loadLogged(() => mounted.current), day: () => void food?.loadDay(day) });
  /** `queued`: the caller keeps it on the phone when there is no signal, so that is not shown as an error. */
  async function quickAdd(key: string, sources: string[], list: QuickItem[], opts: { undoMessage?: string; queued?: boolean } = {}): Promise<'added' | 'failed' | 'no-signal'> {
    const me2 = me;
    const ws = workspaceId;
    if (!food || !me2 || !ws || logging.current) return 'failed';
    logging.current = true;
    setAddingKey(key);
    setBoxError(null);
    try {
      const deps = {
        workspaceId: ws,
        mealRefs: (d: IsoDate) => fetchMealRefs(me2, ws, d),
        add: addFoodToMeal,
        isTransient: (e: unknown) => e instanceof FoodCallError && e.offline,
        isNoSignal: (e: unknown) => e instanceof FoodCallError && e.noSignal,
        isRefused,
        newKey: randomUUID,
        versionsToLog,
        unsure: { notes: unsureAdds, ids: unsureIds(ws, target, sources) },
      };
      // A meal's keys are shared with its one-by-one list; `queued` is given for meals only.
      const r = await tryAddFoods(deps, target, sources, list, opts.queued === undefined ? addKeys.current : mealAddKeys);
      if (r.kind === 'no-signal' && opts.queued) return 'no-signal';
      if (r.kind !== 'added') {
        const e = r.kind === 'failed' ? r.error : null;
        setBoxError(e instanceof QuickAddTooMany ? e.message : foodErrorMessage(e instanceof FoodCallError ? e.code : null, r.kind === 'no-signal' || (e instanceof FoodCallError && e.noSignal)));
        return 'failed';
      }
      tapHaptic();
      const add = r.keys[0] ?? r.mealId;
      if (opts.undoMessage) showUndo({ message: opts.undoMessage, meals: [], foods: { add, mealId: r.mealId, keys: r.keys, meal: target.meal, day: target.day } });
      setAdded((a) => withTick(a, targetAt, key, add));
      refreshLists(target.day);
      return 'added';
    } finally {
      logging.current = false;
      setAddingKey(null);
    }
  }

  function addRecentFood(f: RecentFood) {
    const key = `food:${f.foodId}`;
    openBox({ kind: 'food', key, name: f.name, food: null, loadError: null, rowFoodId: f.foodId });
    // The list rows carry no servings: read them now. A late answer only fills the box it was read for.
    const fill = (got: Partial<Extract<ServingTarget, { kind: 'food' }>>) => mounted.current && setBox((b) => (b?.kind === 'food' && b.key === key ? { ...b, ...got } : b));
    withPacketsRead(fetchFoodToLog(f.versionId, f.usual), f.foodId, packetsRead.current).then(
      (v) => fill({ food: v, loadError: null }),
      (e: unknown) => fill({ loadError: foodLoadErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal) }),
    );
  }

  // The amount step opens the version + adds, at the usual amount (read when tapped: the list rows carry no servings).
  function openRecentFood(f: RecentFood) {
    if (opening.current) return;
    opening.current = true;
    setError(null);
    fetchFoodToLog(f.versionId, f.usual)
      .then((v) => mounted.current && openFood(v), (e: unknown) => mounted.current && setError({ code: 'food_open_failed', text: foodLoadErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal) }))
      .finally(() => {
        opening.current = false;
      });
  }

  function addPastMeal(m: LoggedMealCard) {
    const b = pastMealBox(m, today, food?.history.find((h) => h.id === m.mealId), m);
    if (b) openBox({ kind: 'meal', box: b });
    else openPastMeal(m);
  }

  function openPastMeal(card: (PickedMeal & { mealIds?: readonly string[] }) | null, from?: MealBox) {
    const open = (m: PickedMeal) => {
      setFoodTarget(target);
      setPickedMeal(m, from ? [from.source, ...from.keys] : [m.mealId, ...pastMealKeys(card ?? m)]);
      router.push('/food/logged-meal');
    };
    openFoodList({ busy: logging.current, close: closeBox, open }, card);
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
    const label: LabelFields = {};
    const labelErrors: string[] = [];
    for (const k of LABEL_KEYS) {
      const r = parseLabelInput(k, labelText[k]);
      if ('error' in r) labelErrors.push(r.error);
      else if (r.value !== null) label[k] = r.value;
    }
    labelErrors.push(...labelProblems(label, macros));
    if (labelErrors.length > 0) setLabelOpen(true); // and it stays open while the number is retyped
    const all = [...errors, ...labelErrors, ...mealProblems({ macros, hasPhoto: false, name: manualName, note: '' })];
    setManualProblems(all);
    if (all.length > 0) return;
    logging.current = true;
    Keyboard.dismiss();
    setIsLogging(true);
    const touched = picked !== null;
    const name = manualName.trim();
    void food
      .save(null, { ...savedTime({ isNew: true, touched, day: when.day, minutes: when.minutes, openedOn: today }), name, note: '', macros, coachMealId: null, label }, { kind: 'none' })
      .then(() => {
        tapHaptic();
        setManualName('');
        setManualText({ calories: '', protein: '', carbs: '', fat: '' });
        setLabelText(noLabel);
        setLabelOpen(false);
        router.back();
      })
      .catch(() => setManualProblems(["Couldn't keep that meal on your phone. Free up some space and try again."]))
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

  // Remove on a list row: it goes at once, with Undo. The marker is saved behind it; if that fails the row comes back.
  // `queued`: meals of the row still waiting to be sent. They go first, so the server's logged time is not after the marker.
  function removeRow(kind: HiddenKind, key: string, rowAt: string | null, title: string, queued: string[] = []) {
    if (!food) return;
    const { sendNow } = food;
    const sendFirst = async () => {
      if (!(await sendNow(queued))) throw new FoodCallError(null, true);
    };
    const item = removedRows.remove(kind, key, rowAt, queued.length > 0 ? sendFirst : undefined);
    if (!item) return;
    setError(null);
    undoId.current += 1;
    setUndo({ id: undoId.current, message: removedMessage(title), meals: [], hidden: item });
  }

  function undoLast() {
    if (undo?.hidden) {
      removedRows.putBack(undo.hidden);
      setUndo(null);
      return;
    }
    if (!food || !undo) return;
    undoAdded({ undoFoods: (f) => void undoFoods(f), removeMeal: (m) => void food.remove(m), unmarkCopies: (ids) => void food.unmarkCopies(ids).catch(() => undefined) }, undo);
    setUndo(null);
  }

  async function undoFoods(f: AddedFoods) {
    // The row's "Added" tick goes too, so its + is back.
    setAdded((a) => withoutTick(a, f.add));
    const r = await undoFoodsSafely({ findItemId: findItemIdByKey, remove: deleteMealItem, tidy: async (id) => food?.tidyMeal(id) }, f.mealId, f.keys, f.meal);
    // Reload either way, so the day shows what is really there.
    refreshLists(f.day);
    if (!r.ok && mounted.current) setError({ code: 'meal_item_failed', text: r.text });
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

  // " · 2 servings" after the kcal, in the darker bold; nothing for one serving (or when the number is not known).
  const servingsPart = (size: string | null, after: boolean) =>
    size ? (
      <>
        {after ? ' · ' : ''}
        <Text style={font(700, 13)}>{size}</Text>
      </>
    ) : null;

  // A recipe row of Assigned: as a meal row. + opens the box in servings; the row opens the recipe.
  function renderRecipeRow(r: RecipeItem) {
    const meta = `${Math.round(r.perServing.kcal)} kcal · ${coachTag}`;
    return (
      <View key={`recipe:${r.id}`} style={styles.row}>
        <Pressable
          onPress={() => router.push({ pathname: '/recipes/[id]', params: { id: r.id, day: when.day } })}
          accessibilityRole="button"
          accessibilityLabel={`${r.name}, ${meta}`}
          accessibilityHint="Opens the recipe"
          testID={`meal-use-${r.name}`}
          style={({ pressed }) => [styles.rowMain, pressed && { opacity: pressedOpacity }]}
        >
          <MealThumb uri={r.photo ? recipeUrls[r.photo.thumbPath] : undefined} />
          <View style={styles.flex}>
            <Text style={font(700, 16)} numberOfLines={2}>{r.name}</Text>
            <Text style={[font(500, 13), foodText.muted, styles.numbers]}>{meta}</Text>
          </View>
        </Pressable>
        {isAdded(`recipe:${r.id}`) ? addedTag(`meal-added-${r.name}`) : <FoodPlusButton onPress={() => openBox({ kind: 'meal', box: recipeBox(r) })} disabled={quickBusy} label={`Add ${r.name} to ${target.meal}`} testID={`meal-log-${r.name}`} ph="log_meal_one_tap" />}
      </View>
    );
  }

  // One meal row of Assigned / Saved: the meal word (if any), the name and its kcal (never a date), + logs it, the row opens it to check first.
  function renderMealRow(m: MealSearchItem, meta: string, slot: string | null, title: string = m.name, onRemove?: () => void, once?: RowSize) {
    const size = !once || once.servings === 1 ? null : servingsText(once.servings);
    const uri = m.thumbPath ? (m.source === 'coach' ? coachUrls[m.thumbPath] : ownUrls[m.thumbPath]) : undefined;
    const row = (
      <View key={m.key} style={styles.row}>
          <Pressable
            onPress={() => router.push({ pathname: '/food/meal', params: { ...prefillParams(m), ...formParams() } })}
            accessibilityRole="button"
            accessibilityLabel={`${title}, ${[meta, size].filter(Boolean).join(' · ')}`}
            accessibilityHint="Opens it to check or change before saving"
            testID={`meal-use-${m.name}`}
            {...(onRemove ? removeAction(onRemove) : {})}
            style={({ pressed }) => [styles.rowMain, pressed && { opacity: pressedOpacity }]}
          >
            <MealThumb uri={uri} />
            <View style={styles.flex}>
              {slot ? <Text style={[foodText.overline]}>{slot}</Text> : null}
              <Text style={font(700, 16)} numberOfLines={2}>{title}</Text>
              {meta || size ? (
                <Text style={[font(500, 13), foodText.muted, styles.numbers]}>
                  {meta}
                  {servingsPart(size, meta !== '')}
                </Text>
              ) : null}
            </View>
          </Pressable>
          {isAdded(...loggedMealKeys(once?.keys ?? [m.key])) ? addedTag(`meal-added-${m.name}`) : <FoodPlusButton onPress={() => openMealBox(m, title, once)} disabled={quickBusy} label={`Add ${m.name} to ${target.meal}`} testID={`meal-log-${m.name}`} ph="log_meal_one_tap" />}
      </View>
    );
    return onRemove ? (
      <SwipeRemoveRow key={m.key} name={title} onRemove={onRemove} testID={`meal-swipe-${m.name}`}>
        {row}
      </SwipeRemoveRow>
    ) : (
      row
    );
  }

  const quickBusy = isLogging || addingKey !== null;
  const addedTag = (testID: string) => (
    <View style={styles.added} testID={testID} accessible accessibilityLabel={`Added to ${target.meal}`}>
      <TickMark />
      <Text style={[font(700, 14), styles.addedText]}>Added</Text>
    </View>
  );

  // A food from Recent & frequent: its usual amount, kcal and P/C/F; + opens the serving box, the row opens the amount step.
  function renderRecentFood(f: RecentFood) {
    const k = `food:${f.foodId}`;
    const amount = amountLabel(f.usual);
    const meta = rowMeta(recentFoodMeta(f));
    const remove = () => removeRow('recent_food', f.foodId, f.lastLoggedAt, f.name);
    return (
      <SwipeRemoveRow key={k} name={f.name} onRemove={remove} testID={`recent-food-swipe-${f.name}`}>
      <View style={styles.row}>
        <FoodHeartButton on={isFav(f.foodId)} onPress={() => void toggleHeart(f.foodId, f.versionId, f.usual)} name={f.name} testID={`recent-food-heart-${f.name}`} />
        <Pressable
          onPress={() => openRecentFood(f)}
          accessibilityRole="button"
          accessibilityLabel={`${f.name}, ${meta}`}
          accessibilityHint="Opens it to choose the amount"
          testID={`recent-food-${f.name}`}
          {...removeAction(remove)}
          style={({ pressed }) => [styles.rowMain, pressed && { opacity: pressedOpacity }]}
        >
          <View style={styles.flex}>
            <Text style={font(700, 16)} numberOfLines={2} maxFontSizeMultiplier={1.3}>{f.name}</Text>
            <Text style={[font(500, 13), foodText.muted, styles.numbers]} numberOfLines={2} maxFontSizeMultiplier={1.3}>{meta}</Text>
          </View>
        </Pressable>
        {isAdded(k) ? (
          addedTag(`recent-food-added-${f.name}`)
        ) : (
          <FoodSmallPlusButton onPress={() => addRecentFood(f)} disabled={quickBusy} busy={addingKey === k} label={`Add ${f.name}, ${amount}, to ${target.meal}`} testID={`recent-food-add-${f.name}`} ph="log_recent_food_add" />
        )}
      </View>
      </SwipeRemoveRow>
    );
  }

  // Saved > Foods (board 6): scanned foods, then the ones I created; a heart, the amount, a tag, and "+" to add one.
  // A list that could not be read: say so and offer Retry (a failed read is never shown as an empty list).
  const listRetry = (testID: string, text: string) => (
    <View style={styles.more} testID={testID}>
      <Text style={[font(500, 14), foodText.muted, styles.flex]} accessibilityLiveRegion="polite">{text}</Text>
      <Pressable onPress={() => loadLists()} accessibilityRole="button" accessibilityLabel="Retry" testID={`${testID}-retry`} style={styles.retryBtn}>
        <Text style={font(700, 14)}>Retry</Text>
      </Pressable>
    </View>
  );
  function renderSavedFoods() {
    const hidden = hiddenIn(hiddenMarks, 'saved_food');
    const loggedAt = lastLoggedByFood(logged ?? []);
    const shown = <F extends { id: string; food: { addedAt: string } }>(l: F[]) => l.filter((r) => !hidden(r.id, laterOf(r.food.addedAt, loggedAt.get(r.id))));
    const uses = foodUses(firstLogged ?? []); // for the order only
    const rows = sortSavedFoods(
      savedFoodRows(
        shown(scanned.map((f) => ({ id: f.dbFoodId, food: f }))),
        shown(created.map((f) => ({ id: f.foodId ?? f.versionId, food: f }))),
        savedQuery,
        foodTag,
      ).map((r) => {
        const withPacket = withPacketServing(r.food, r.id, packets);
        const add = myFoodQuickAdd(withPacket, favs ?? [], `sfood:${r.id}`);
        const atAmount = add ? { ...withPacket, last: { servingLabel: add.servingLabel, quantity: add.quantity } } : null;
        return { ...r, add, atAmount, numbers: atAmount ? lastNutrients(atAmount) : null };
      }),
      foodSort,
      (r) => ({ addedAt: r.food.addedAt, uses: uses.get(r.id) ?? 0, kcal: r.numbers?.kcal ?? null, protein: r.numbers?.protein ?? null }),
    );
    return (
      <>
        <View style={[styles.chips, styles.chipsAboveCard]}>
          {FOOD_TAG_CHIPS.map((c) => (
            <FoodChip key={c.key} compact label={c.label} selected={foodTag === c.key} onPress={() => setFoodTag(c.key)} testID={`add-foods-tag-${c.key}`} />
          ))}
          <FoodSortButton value={foodSort} open={sortAt !== null} page={page} onOpen={setSortAt} />
        </View>
        {rows.length === 0 && listsFailed ? (
          listRetry('add-saved-foods-error', "Couldn't load your saved foods.")
        ) : rows.length === 0 ? (
          <View style={styles.emptyBox} testID="add-saved-foods-empty">
            <Text style={font(800, 16)}>{savedFoodsEmptyTitle(savedQuery, foodTag)}</Text>
            <Text style={[font(500, 14), foodText.muted]}>{savedQuery.trim() ? 'Try another name.' : 'Foods you scan are kept here automatically.'}</Text>
          </View>
        ) : (
          <FoodGroup insetRight clip testID="add-saved-foods-list">
            {rows.map((r) => {
              const f = r.food;
              const k = `sfood:${r.id}`;
              const add = r.add;
              const atAmount = r.atAmount;
              const amount = atAmount ? favoriteMeta(atAmount) : null;
              const remove = () => removeRow('saved_food', r.id, laterOf(r.food.addedAt, loggedAt.get(r.id)), titleCaseIfShouting(f.snapshot.name));
              const meta = rowMeta(r.tag === 'Created' && !f.snapshot.brand ? 'Created by you' : tidyBrand(f.snapshot.brand), amount);
              return (
                <SwipeRemoveRow key={k} name={f.snapshot.name} onRemove={remove} testID={`saved-food-swipe-${f.snapshot.name}`}>
                <View style={styles.row}>
                  <FoodHeartButton on={isFav(r.id)} onPress={() => void (add && toggleHeart(r.id, f.versionId, add))} disabled={!add} name={f.snapshot.name} testID={`saved-food-heart-${f.snapshot.name}`} />
                  <Pressable
                    onPress={() => openFood(f)}
                    accessibilityRole="button"
                    accessibilityLabel={[f.snapshot.name, meta, r.tag].filter(Boolean).join(', ')}
                    accessibilityHint="Opens it to choose the amount"
                    testID={`saved-food-${f.snapshot.name}`}
                    {...removeAction(remove)}
                    style={({ pressed }) => [styles.rowMain, pressed && { opacity: pressedOpacity }]}
                  >
                    <View style={styles.flex}>
                      <Text style={font(700, 16)} numberOfLines={2} maxFontSizeMultiplier={1.3}>{titleCaseIfShouting(f.snapshot.name)}</Text>
                      {meta ? <Text style={[font(500, 13), foodText.muted, styles.numbers]} maxFontSizeMultiplier={1.3}>{meta}</Text> : null}
                      <View style={[styles.tagPill, { borderColor: r.tag === 'Scanned' ? palette.copperText : palette.borderStrong }]}>
                        <Text style={[font(700, 11), { color: r.tag === 'Scanned' ? palette.copperText : palette.text2 }]} maxFontSizeMultiplier={1.3} testID={`saved-food-tag-${f.snapshot.name}`}>{r.tag}</Text>
                      </View>
                    </View>
                  </Pressable>
                  {add && atAmount ? (
                    isAdded(k) ? (
                      addedTag(`saved-food-added-${f.snapshot.name}`)
                    ) : (
                      <FoodSmallPlusButton onPress={() => openBox({ kind: 'food', key: k, name: titleCaseIfShouting(f.snapshot.name), food: atAmount, loadError: null })} disabled={quickBusy} busy={addingKey === k} label={`Add ${f.snapshot.name} to the meal`} testID={`saved-food-add-${f.snapshot.name}`} />
                    )
                  ) : null}
                </View>
                </SwipeRemoveRow>
              );
            })}
          </FoodGroup>
        )}
        {rows.length > 0 && !savedQuery.trim() ? (
          <Text style={[font(500, 12), foodText.muted, styles.helper]} testID="add-saved-foods-helper" maxFontSizeMultiplier={1.3}>
            {foodTag === 'all' ? `Every food you scan is kept here automatically${foodSort === 'recent' ? ', newest first' : ''}. Tap "+" to pick the amount and add one.` : 'The search box filters by name or brand inside this tag.'}
          </Text>
        ) : null}
      </>
    );
  }

  // A favorite at the serving and amount it was saved with: heart (left) removes it, the row opens the amount step, + opens the serving box.
  function renderFavorite(f: ListedFood) {
    const k = `fav:${f.dbFoodId}`;
    const withPacket = withPacketServing(f, f.dbFoodId, packets);
    const add = recentQuickAdd(withPacket, '');
    const amount = rowMeta(favoriteMeta(withPacket));
    return (
      <View key={k} style={styles.row}>
        <FoodHeartButton on={isFav(f.dbFoodId)} onPress={() => void toggleHeart(f.dbFoodId, f.versionId, f.last ?? { servingLabel: add?.servingLabel ?? '', quantity: add?.quantity ?? 1 })} name={f.snapshot.name} testID={`favorite-heart-${f.snapshot.name}`} />
        <Pressable
          onPress={() => openFood(f)}
          accessibilityRole="button"
          accessibilityLabel={[f.snapshot.name, amount].filter(Boolean).join(', ')}
          accessibilityHint="Opens it to choose the amount"
          testID={`favorite-${f.snapshot.name}`}
          style={({ pressed }) => [styles.rowMain, pressed && { opacity: pressedOpacity }]}
        >
          <View style={styles.flex}>
            <Text style={font(700, 16)} numberOfLines={2} maxFontSizeMultiplier={1.3}>{f.snapshot.name}</Text>
            {amount ? <Text style={[font(500, 13), foodText.muted, styles.numbers]} numberOfLines={2} maxFontSizeMultiplier={1.3}>{amount}</Text> : null}
          </View>
        </Pressable>
        {add ? (
          isAdded(k) ? (
            addedTag(`favorite-added-${f.snapshot.name}`)
          ) : (
            <FoodSmallPlusButton onPress={() => openBox({ kind: 'food', key: k, name: f.snapshot.name, food: { ...withPacket, last: { servingLabel: add.servingLabel, quantity: add.quantity } }, loadError: null })} disabled={quickBusy} busy={addingKey === k} label={`Add ${f.snapshot.name} to ${target.meal}`} testID={`favorite-add-${f.snapshot.name}`} ph="log_favorite_add" />
          )
        ) : null}
      </View>
    );
  }

  // A meal from Meals you logged: what was in it, then slot · day, then kcal · servings; "Add all N" opens the serving box, the row opens the picker.
  function renderPastMeal(m: LoggedMealCard) {
    const k = `meal:${m.mealId}`;
    const day = `${m.slot} · ${recentDayLabel(m.eatenOn, today)}`;
    const size = m.servings === 1 ? null : servingsText(m.servings);
    const meta = [day, `${m.kcal} kcal`, size].filter(Boolean).join(' · ');
    const n = m.items.length;
    const remove = () => removeRow('past_meal', m.hideKey, m.lastLoggedAt, m.contents);
    return (
      <SwipeRemoveRow key={k} name={m.contents} onRemove={remove} testID={`logged-meal-swipe-${m.mealId}`}>
      <View style={styles.row}>
        <Pressable
          onPress={() => openPastMeal(m)}
          accessibilityRole="button"
          accessibilityLabel={`${m.contents}, ${meta}`}
          accessibilityHint="Opens it to choose which foods to add"
          testID={`logged-meal-${m.mealId}`}
          {...removeAction(remove)}
          style={({ pressed }) => [styles.rowMain, pressed && { opacity: pressedOpacity }]}
        >
          <View style={styles.flex}>
            <Text style={font(700, 16)} numberOfLines={2}>{m.contents}</Text>
            <Text style={[font(500, 13), foodText.muted, styles.numbers]}>{day}</Text>
            <Text style={[font(500, 13), foodText.muted, styles.numbers]}>
              {`${m.kcal} kcal`}
              {servingsPart(size, true)}
            </Text>
          </View>
        </Pressable>
        {isAdded(...pastMealKeys(m)) ? (
          addedTag(`logged-meal-added-${m.mealId}`)
        ) : (
          <Pill title={`Add all ${n}`} add label={`Add all ${n} to ${target.meal}: ${m.contents}`} disabled={quickBusy} testID={`logged-meal-add-${m.mealId}`} ph="log_logged_meal_add_all" onPress={() => addPastMeal(m)} />
        )}
      </View>
      </SwipeRemoveRow>
    );
  }

  return (
    // iOS shows this as a page sheet below the status bar; Android's modal is full screen, so it keeps the top inset
    // too (the Android emulator check, 1 Dec 2026: the title sat under the status bar).
    <SafeAreaView style={styles.fill} edges={Platform.OS === 'android' ? ['top', 'left', 'right', 'bottom'] : ['left', 'right', 'bottom']}>
      <RowSwipeContext.Provider value={swipeRows.host}>
      <ScrollView onScrollBeginDrag={swipeRows.closeOpen} style={styles.fill} contentContainerStyle={[styles.scroll, { paddingBottom: 220 + insets.bottom }]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets keyboardDismissMode="on-drag">
        <View style={styles.column}>
          <View style={styles.head}>
            <LogWhenTitle when={when} today={today} onChange={setPicked} testID="add-meal-when" />
            <CloseButton testID="add-meal-close" onPress={() => router.back()} />
          </View>

          {tab !== 'manual' ? (
            <>
              <View style={styles.search}>
                <SearchIcon />
                <FoodInput
                  value={tab === 'saved' ? savedQuery : query}
                  onChangeText={searchChange}
                  placeholder={tab === 'saved' ? 'Search saved' : 'Search foods and meals'}
                  accessibilityLabel={tab === 'saved' ? 'Search saved' : 'Search foods and meals'}
                  testID={tab === 'saved' ? 'add-saved-search' : 'meal-search'}
                  autoCorrect={false}
                  autoCapitalize="none"
                  returnKeyType="search"
                  wrapStyle={styles.flex}
                  style={[font(500, 16), styles.searchInput]}
                />
              </View>
              <View style={[styles.chipsOne, narrow && { gap: 4 }]} accessibilityRole="radiogroup" accessibilityLabel="Show">
                {LOG_CHIPS.map((c) => (
                  <FoodChip
                    key={c.key}
                    label={c.key === 'assigned' && assigned.length > 0 ? `${c.label} ${assigned.length}` : c.label}
                    accessibilityLabel={c.key === 'assigned' && assigned.length > 0 ? `Assigned, ${assigned.length} from your coach` : c.label}
                    selected={tab === c.key}
                    compact
                    tight={narrow}
                    icon={c.key === 'favorites' ? 'heart' : c.key === 'saved' ? 'bookmark' : undefined}
                    testID={`add-tab-${c.key}`}
                    onPress={() => {
                      const next = chipTapped(c.key);
                      if (next.clearQuery) setQuery('');
                      setTab(next.tab);
                    }}
                  />
                ))}
              </View>
            </>
          ) : (
            <Pressable onPress={() => setTab('search')} accessibilityRole="button" accessibilityLabel="Back to search" testID="add-manual-back" style={({ pressed }) => [styles.back, pressed && { opacity: pressedOpacity }]}>
              <Text style={font(700, 15)}>‹ Back to search</Text>
            </Pressable>
          )}

          {createdName !== null ? (
            <Text style={[font(700, 13), { color: palette.copperText }]} accessibilityLiveRegion="polite" testID="add-created-note">
              {`✓ ${createdName || 'Your food'} is saved in Saved > Foods > Created`}
            </Text>
          ) : null}
          {error ? <ErrorText testID="add-meal-error" code={error.code}>{error.text}</ErrorText> : null}

          {tab === 'search' ? <FoodSectionLabel style={styles.heading}>{searching ? 'Matches' : showNew || waiting ? 'Recent & frequent foods' : 'Recent & frequent'}</FoodSectionLabel> : null}
        </View>

        {tab !== 'search' ? <View style={styles.column}>
          {tab === 'favorites' ? (
            <>
              <FoodSectionLabel style={styles.heading}>Your favorites</FoodSectionLabel>
              {favs === null && listsFailed ? (
                listRetry('add-favorites-error', "Couldn't load your favorites.")
              ) : favs === null ? (
                <FoodSkeleton rows={3} testID="add-favorites-loading" />
              ) : favs.length === 0 ? (
                <FoodGroup insetRight testID="add-favorites-empty">
                  <View style={styles.emptyCard}>
                    <HeartIcon size={26} />
                    <Text style={font(800, 16)}>No favorites yet</Text>
                    <Text style={[font(500, 14), foodText.muted, styles.centerText]}>Tap the heart on any food to keep it here for one-tap logging.</Text>
                    <Pill title="Go to Recent" testID="add-favorites-recent" onPress={() => setTab('search')} />
                  </View>
                </FoodGroup>
              ) : (
                <FoodGroup insetRight testID="add-favorites-list">{favs.filter((f) => isFav(f.dbFoodId)).map(renderFavorite)}</FoodGroup>
              )}
              {favs !== null && favs.length > 0 ? <Text style={[font(500, 13), foodText.muted, styles.hint]}>Tap a filled heart to remove it from favorites (it stays in Recent). Foods only.</Text> : null}
            </>
          ) : null}

          {tab === 'assigned' ? (
            <>
              <FoodSectionLabel style={styles.heading}>Assigned by your coach</FoodSectionLabel>
              {recipesState.status === 'failed' || recipesState.status === 'offline' ? (
                <ErrorText testID="add-assigned-error" code="food_list_failed">
                  {recipesState.status === 'offline' ? 'No signal. Check your connection and try again.' : "Couldn't load your recipes. Please try again."}
                </ErrorText>
              ) : null}
              {assigned.length === 0 && recipesState.status === 'loading' ? (
                <FoodSkeleton rows={3} />
              ) : assigned.length === 0 ? (
                <View style={styles.emptyBox} testID="add-assigned-empty">
                  <Text style={font(800, 16)}>Nothing assigned yet</Text>
                  <Text style={[font(500, 14), foodText.muted]}>Meals your coach sets for you show up here. You can search for a food or type calories from Create.</Text>
                  <View style={styles.actions}>
                    <Pill title="Search" testID="add-assigned-search" ph="log_assigned_search" onPress={() => setTab('search')} />
                    <Pill title="Type calories" testID="add-assigned-manual" ph="log_assigned_manual" onPress={() => setTab('manual')} />
                  </View>
                </View>
              ) : (
                <FoodGroup insetRight testID="add-assigned-list">
                  {assigned.map((e) => (e.kind === 'meal' ? renderMealRow(e.item, [kcalLabel(e.item), coachTag].filter(Boolean).join(' · '), null) : renderRecipeRow(e.item)))}
                </FoodGroup>
              )}
              {assigned.length > 0 ? <Text style={[font(500, 13), foodText.muted, styles.hint]}>Tap + to log it as eaten</Text> : null}
            </>
          ) : null}

          {tab === 'manual' ? (
            <View style={styles.manual} testID="add-manual">
              <Text style={foodText.heading} accessibilityRole="header">Type calories</Text>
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
              <View style={styles.nutritionHead}>
                <Text style={font(700, 15)}>Nutrition</Text>
                <TextButton title="Done" testID="add-manual-done" onPress={() => Keyboard.dismiss()} />
              </View>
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
                        // React Native adds its own "Done" bar above a number pad, which floated over the Log meal button next to the
                        // Done beside Nutrition. An id with no InputAccessoryView behind it turns that bar off: one Done, nothing over Log meal.
                        inputAccessoryViewID="add-manual-no-accessory"
                        returnKeyType="done"
                        onSubmitEditing={() => Keyboard.dismiss()}
                        placeholder="0"
                        wrapStyle={styles.flex}
                        style={[font(800, 18), styles.number]}
                      />
                      <Text style={[font(700, 14), foodText.muted]}>{k === 'calories' ? 'kcal' : 'g'}</Text>
                    </View>
                  </View>
                ))}
              </View>
              <ManualLabelFields
                text={labelText}
                onChange={(k, v) => {
                  setLabelText((t) => ({ ...t, [k]: v }));
                  if (manualProblems.length > 0) setManualProblems([]);
                }}
                open={labelOpen}
                onToggle={() => setLabelOpen((o) => !o)}
                natural={labelNaturalSugar(typedLabel(labelText))}
              />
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
              <View style={styles.savedSwitch}>
                <Segmented options={SAVED_KINDS} value={savedKind} onChange={setSavedKind} label="Saved" testIDPrefix="add-saved" kit fit />
              </View>
              {!marksReady && savedKind !== 'recipes' ? (
                <FoodSkeleton rows={3} />
              ) : savedKind === 'meals' ? (
                savedMeals.length === 0 ? (
                  <View style={styles.emptyBox} testID="add-saved-meals-empty">
                    <Text style={font(800, 16)}>{savedQuery.trim() ? 'No saved meals match' : 'No saved meals yet'}</Text>
                    <Text style={[font(500, 14), foodText.muted]}>{savedQuery.trim() ? 'Try another name.' : 'Meals you log in Manual show up here, so you can add them again in one tap.'}</Text>
                  </View>
                ) : (
                  <FoodGroup insetRight clip testID="add-saved-meals-list">{savedMealList.map((r) => renderMealRow(r.item, r.meta, r.overline, r.title, () => removeRow('logged_meal', hiddenKey(r.item.key), r.item.lastLoggedAt ?? r.item.lastEatenAt, r.title, r.item.keys.flatMap((k) => food.queuedInRow(k, today))), r.item))}</FoodGroup>
                )
              ) : savedKind === 'foods' ? (
                renderSavedFoods()
              ) : savedRecipeRows.length === 0 ? (
                <View style={styles.emptyBox} testID="add-saved-recipes-empty">
                  <Text style={font(800, 16)}>{savedQuery.trim() ? 'No recipes match' : 'No recipes yet'}</Text>
                  <Text style={[font(500, 14), foodText.muted]}>{savedQuery.trim() ? 'Try another name.' : 'Recipes your coach shares with you appear here.'}</Text>
                </View>
              ) : (
                <FoodGroup insetRight testID="add-saved-recipes-list">
                {savedRecipeRows.map((r) => (
                    <Pressable
                      key={r.id}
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
                ))}
                </FoodGroup>
              )}
            </>
          ) : null}
</View> : null}

        {tab === 'search' ? (
        <View style={styles.column}>
          <FoodGroup insetRight clip testID="add-meal-list">
          {!searching && copies.length > 0 ? (
            <Pressable
              onPress={copy}
              disabled={isLogging}
              accessibilityRole="button"
              accessibilityLabel={copyLabel(when, today)}
              testID="add-meal-copy"
              ph-label="log_meal_copy_yesterday"
              style={({ pressed }) => [styles.foodRow, (pressed || isLogging) && { opacity: pressedOpacity }]}
            >
              <Text style={font(700, 16)}>{copyLabel(when, today)}</Text>
            </Pressable>
          ) : null}
          {waiting ? (
            <View style={styles.more}>
              <View style={styles.flex}>
                <FoodSkeleton rows={6} testID="add-recent-loading" />
              </View>
            </View>
          ) : showNew ? (
            recentFoods.map(renderRecentFood)
          ) : list.length === 0 && !searching ? (
            <Text style={[font(500, 15), foodText.muted, styles.empty]} testID="add-meal-none">
              Search above or scan a barcode
            </Text>
          ) : list.length === 0 && foodRows.length === 0 && foodState !== 'searching' && !(foodState === 'error' && foodSearch.localFailed) ? (
            <Text style={[font(500, 15), foodText.muted, styles.empty]} testID="meal-search-empty">
              {foodState === 'error' ? (foodSearch.searchError ?? "Couldn't search foods.") : 'No matches. Try Search all foods below, or Create.'}
            </Text>
          ) : (
            list.map((m) => {
              const meta = m.source === 'coach' ? [compactMacroLine(m.macros), coachTag].filter(Boolean).join(' · ') : mealSearchMeta(m, today);
              const uri = m.thumbPath ? (m.source === 'coach' ? coachUrls[m.thumbPath] : ownUrls[m.thumbPath]) : undefined;
              return (
                <View key={m.key} style={styles.row}>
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
                    {isAdded(`logged:${m.key}`) ? addedTag(`meal-added-${m.name}`) : <FoodPlusButton onPress={() => openMealBox(m, m.name)} disabled={quickBusy} label={`Add ${m.name} to ${target.meal}`} testID={`meal-log-${m.name}`} ph="log_meal_one_tap" />}
                </View>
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
              <Pressable key={row.key} onPress={row.go} accessibilityRole="button" accessibilityLabel={`${row.name}, ${row.meta}`} testID={row.id} style={({ pressed }) => [styles.foodRow, pressed && { opacity: pressedOpacity }]}>
                  <Text style={font(700, 16)} numberOfLines={2}>{row.name}</Text>
                  <Text style={[font(500, 13), foodText.muted]} numberOfLines={1}>{row.meta}</Text>
                </Pressable>
            );
          })}
          {foodSearch.searching && foodState === 'searching' && foodSearch.steps(ownRead) ? (
            <SearchSteps noLineAbove testID="meal-food-steps" />
          ) : foodSearch.searching && foodState === 'searching' ? (
            <View style={styles.more} testID="meal-food-loading" accessibilityRole="progressbar" accessibilityLabel="Searching foods">
              <View style={styles.flex}>
                <FoodSkeleton rows={1} />
              </View>
              <Text style={[font(500, 15), foodText.muted]} accessibilityLiveRegion="polite">{foodSearch.slow ? 'Still searching…' : 'Searching foods…'}</Text>
            </View>
          ) : null}
          {/* USDA failed under rows on screen; or the Sovafit search did not answer and nothing more came: say so, with Retry. */}
          {foodState === 'error' && (foodRows.length > 0 || foodSearch.localFailed) ? (
            <View style={styles.more} testID="meal-food-error">
              <Text style={[font(500, 14), foodText.muted, styles.flex]} accessibilityLiveRegion="polite">{foodSearch.failureLine(foodRows.length > 0)}</Text>
              <Pressable onPress={foodSearch.retry} accessibilityRole="button" accessibilityLabel="Retry" testID="meal-food-retry" style={styles.retryBtn}>
                <Text style={font(700, 14)}>Retry</Text>
              </Pressable>
            </View>
          ) : null}
          {!searching && loggedFailed ? (
            <View style={styles.more} testID="add-recent-error">
              <Text style={[font(500, 14), foodText.muted, styles.flex]} accessibilityLiveRegion="polite">Couldn't load your recent foods.</Text>
              <Pressable onPress={retryLogged} accessibilityRole="button" accessibilityLabel="Retry recent foods" testID="add-recent-retry" style={styles.retryBtn}>
                <Text style={font(700, 14)}>Retry</Text>
              </Pressable>
            </View>
          ) : null}
          <Pressable onPress={() => openFoodSearch()} accessibilityRole="button" accessibilityLabel="Search all foods" testID="add-meal-food" ph-label="log_add_food" style={({ pressed }) => [styles.foodRow, pressed && { opacity: pressedOpacity }]}>
            <Text style={font(700, 16)}>Search all foods</Text>
            <Text style={[font(500, 13), foodText.muted]}>Brands, regional foods and more</Text>
          </Pressable>
          </FoodGroup>
          {showNew && pastMeals.length > 0 ? (
            <>
              <FoodSectionLabel style={styles.sectionHeading}>Meals you logged</FoodSectionLabel>
              <FoodGroup insetRight clip testID="add-logged-meals">{pastMeals.map(renderPastMeal)}</FoodGroup>
            </>
          ) : null}
        </View>
        ) : null}
      </ScrollView>
      </RowSwipeContext.Provider>
      <View style={[styles.barWrap, { paddingBottom: 8 + insets.bottom }]} pointerEvents="box-none">
        <View style={styles.bar} testID="add-meal-bar">
          <BarButton title="Scan" label="Scan a barcode to add food" icon={<BarcodeIcon size={18} />} testID="add-meal-scan" ph="log_scan_barcode" onPress={openScan} />
          <BarButton title="Photo" label="Add a meal from a photo" icon={<CameraIcon size={18} />} testID="add-meal-photo" ph="log_add_meal_photo" disabled={busy} onPress={askPhoto} />
          <BarButton title="Create" label="Create: custom food, new meal or type calories" icon={<PlusMark size={18} color={palette.ink} />} testID="add-meal-create" ph="log_create_menu" onPress={() => setCreateOpen(true)} />
        </View>
      </View>
      <CreateMenu visible={createOpen} onPick={pickCreate} onClose={() => setCreateOpen(false)} />
      <ServingSheet
        target={box}
        mealWord={target.meal}
        dayWord={recentDayLabel(target.day, today).replace(/^./, (c) => c.toUpperCase())}
        busy={quickBusy}
        error={boxError}
        // Stays open while adding, so a failed add is always seen.
        onClose={() => !logging.current && closeBox()}
        onAddFood={(item) => box?.kind === 'food' && void quickAdd(box.key, [box.key], [fromRow(item, box.rowFoodId)]).then((r) => r === 'added' && closeBox())}
        onAddMeal={(at) => box?.kind === 'meal' && void addMealBox(box.box, at)}
        onRetry={() => {
          const f = box?.kind === 'food' ? recentFoods.find((r) => `food:${r.foodId}` === box.key) : undefined;
          if (f) addRecentFood(f);
        }}
        onOneByOne={() => {
          if (box?.kind === 'meal') openPastMeal(box.box.card, box.box);
        }}
      />
      <View style={[styles.column, styles.toast, { bottom: 76 + insets.bottom }]} pointerEvents="box-none">
        <UndoToast id={undo?.id ?? 0} message={undo?.message ?? null} onUndo={undoLast} onHide={() => setUndo(null)} {...(undo?.hidden ? { durationMs: REMOVE_UNDO_MS } : {})} />
      </View>
      {/* The whole page, to place the Sort menu in. */}
      <View ref={page} collapsable={false} style={styles.page} pointerEvents="none" />
      {sortAt ? <FoodSortMenu at={sortAt} value={foodSort} onChange={setFoodSort} onClose={closeSort} /> : null}
    </SafeAreaView>
  );
}

const Pill = FoodPill;

/** The green tick beside "Added". */
function TickMark() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={palette.successText} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  );
}

/** One of the three buttons on the bottom bar: Scan, Photo, Create. */
function BarButton({ title, label, icon, onPress, testID, ph, disabled = false }: { title: string; label: string; icon: ReactNode; onPress: () => void; testID: string; ph: string; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      testID={testID}
      ph-label={ph}
      style={({ pressed }) => [styles.barButton, (pressed || disabled) && { opacity: pressedOpacity }]}
    >
      {icon}
      <Text style={font(700, 15)} maxFontSizeMultiplier={1.3}>
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  page: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  scroll: { paddingTop: 8, paddingBottom: 220 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', paddingHorizontal: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  search: {
    marginTop: 6,
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: palette.primary,
    backgroundColor: inputFill,
  },
  searchInput: { minHeight: 44 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  // The four pills share a line when they fit; otherwise whole pills wrap to the next line.
  nutritionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  retryBtn: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  helper: { marginTop: 12, textAlign: 'center' },
  chipsAboveCard: { marginBottom: 12 },
  tagPill: { alignSelf: 'flex-start', marginTop: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
  chipsOne: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 10 },
  back: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  barWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 8, paddingBottom: 8, backgroundColor: palette.bg },
  bar: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', paddingHorizontal: 16, flexDirection: 'row', gap: 8 },
  barButton: { flex: 1, minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderColor: palette.borderStrong, backgroundColor: palette.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  pill: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, borderColor: palette.borderStrong, backgroundColor: palette.bg, alignItems: 'center', justifyContent: 'center' },
  photo: { flexDirection: 'row', gap: 6 },
  // Group spacing (ui-rules, as Settings): the first label sits close under the chips, the next section a section gap
  // below the card, and every label a label gap above its card.
  heading: { marginTop: groupSpace.headerToLabel, marginBottom: groupSpace.labelToCard },
  sectionHeading: { marginTop: groupSpace.betweenSections, marginBottom: groupSpace.labelToCard },
  // Saved: Logged meals | Recipes under the chips, and the list a group gap under it.
  savedSwitch: { marginTop: groupSpace.headerToLabel, marginBottom: groupSpace.headerToLabel },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingLeft: 16, paddingRight: 16 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 12 },
  empty: { padding: 16 },
  foodRow: { minHeight: 60, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8 },
  more: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14 },
  tabs: { marginTop: 10 },
  pad: { paddingHorizontal: 16 },
  hint: { marginTop: 10 },
  numbers: { fontVariant: ['lining-nums', 'tabular-nums'] },
  savedSearch: { marginTop: 10, marginBottom: 12 },
  // Empty states sit straight under their label, on the same left edge (no card, no indent).
  emptyCard: { alignItems: 'center', gap: 8, paddingVertical: 22, paddingHorizontal: 16 },
  centerText: { textAlign: 'center' },
  emptyBox: { gap: groupSpace.insideRows, alignItems: 'flex-start' },
  manual: { gap: 12, paddingTop: 16 },
  field: { gap: 6 },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14, justifyContent: 'center' },
  unitBox: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  number: { minHeight: 44, fontVariant: ['lining-nums', 'tabular-nums'] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cell: { width: '47%', flexGrow: 1 },
  logButton: { minHeight: 52, borderRadius: 26, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  onPrimary: { color: palette.onPrimary },
  toast: { position: 'absolute', left: 0, right: 0, bottom: 76 },
  added: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 4 },
  addedText: { color: palette.successText },
});
