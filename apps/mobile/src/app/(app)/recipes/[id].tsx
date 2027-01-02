import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Fragment, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  IsoDateSchema,
  foodErrorMessage,
  localToday,
  startCook,
  stepCook,
  addedToast,
  entryButtonState,
  suggestedMealForDate,
  type DefaultMeal,
} from '@caltracker/shared';
import { AddToCard } from '@/components/food/add-to-card';
import { CategoryChips } from '@/components/food/category-chips';
import { PrepareServings } from '@/components/food/cook-servings';
import { RecipeAmountSheet } from '@/components/food/recipe-amount-sheet';
import { RecipeNutritionCard } from '@/components/food/recipe-nutrition-card';
import { RecipeShoppingButton } from '@/components/food/recipe-shopping-button';
import { SHOPPING_LIST_ROUTE, ShoppingListButton } from '@/components/food/shopping-list-button';
import { UndoToast } from '@/components/food/undo-toast';
import { recipeStepRuns, recipeTotalTimeLine } from '@caltracker/shared';
import { font, foodText, runFont } from '@/components/food/food-type';
import { ClockIcon, PersonIcon, StarIcon } from '@/components/food/icons';
import { PeopleIcon } from '@/components/coach/icons';
import { RecipeTag } from '@/components/food/recipe-tag';
import { useRecipeSharing } from '@/components/food/recipe-sharing';
import { Button, Card, ErrorText, Screen, TextButton } from '@/components/ui';
import { recipePageLook } from '@/components/ui/painter-recipe';
import { accentWashImage } from '@/components/ui/painter-style';
import { BackButton, RoundButton } from '@/components/ui/nav-buttons';
import { tapHaptic } from '@/lib/log-notifications';
import { addFoodToDayWithRetry } from '@/lib/add-food-flow';
import {
  FoodCallError,
  addFoodToMeal,
  fetchMealRefs,
} from '@/lib/food-items-api';
import {
  fetchRecipeIngredients,
  recipePhotoUrls,
  type RecipeIngredientRow,
} from '@/lib/recipes-api';
import {
  cookAmountLine,
  ingredientsTitle,
  logLabel,
  makesLine,
  recipeStarLabel,
  scaledNumbers,
  DESCRIPTION_LINES,
  descriptionIsLong,
  nameFit,
  nameWords,
} from '@/lib/recipes-logic';
import { STEP_NUMBER_MAX_SCALE, breakLongWords, isLargeText, stackWhenLarge, stackedFill, stepDotSize, stepLayout } from '@/lib/large-text';
import { useRecipes } from '@/lib/use-recipes';
import { useCommunityRecipes } from '@/lib/use-new-stickers';
import { useSourceLine } from '@/lib/use-source-line';
import { useRecipeOnList, useShoppingCount } from '@/lib/use-shopping-count';
import { useSession } from '@/lib/session';
import { useFood } from '@/lib/use-food';
import { contentMaxWidth, palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * One recipe (drawing-v10, 29 Dec 2026): photo, the hero card (who it is from, name, time, what it makes, categories),
 * ONE nutrition card for 1 serving, ONE "Servings to prepare" card that sets the ingredient amounts, the ingredients
 * (clients see them on coach recipes), "How to make it" and notes. "Log 1 serving" asks which meal; "Log a different
 * amount" picks the amount first. Both log the recipe's current version (the server works out the numbers, so a later
 * edit never changes what was logged). The header's list button and "Add to shopping list" put the recipe on the
 * shopping list at the servings to prepare.
 */
export default function RecipeDetailScreen() {
  const router = useRouter();
  const { scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  // Large text: each step's number sits above its words (null at normal sizes, where the styles below stay as drawn).
  const stacked = stepLayout(fontScale);
  // Accessibility text sizes: rows whose parts no longer fit side by side go one under the other (28 Dec 2026).
  const large = isLargeText(fontScale);
  const food = useFood();
  const { session, workspace } = useSession();
  const params = useLocalSearchParams<{ id?: string; day?: string }>();
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const { recipes, favourites, status, reload, toggleStar } = useRecipes();
  const recipe = recipes.find((r) => r.id === params.id) ?? null;

  const [today] = useState(() => localToday());
  const dayParam =
    IsoDateSchema.safeParse(params.day).success && params.day
      ? params.day
      : undefined;
  const day = dayParam && dayParam <= today ? dayParam : today;

  const [ingredients, setIngredients] = useState<RecipeIngredientRow[] | null>(
    null,
  );
  const recipeId = recipe?.id ?? null;
  const versionId = recipe?.versionId ?? null;
  useEffect(() => {
    if (!recipeId) return;
    let alive = true;
    setIngredients(null);
    void fetchRecipeIngredients(recipeId).then(
      (rows) => alive && setIngredients(rows),
      () => alive && setIngredients([]),
    );
    return () => {
      alive = false;
    };
  }, [recipeId, versionId]);

  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const photoPath = recipe?.photo?.path ?? null;
  useEffect(() => {
    if (!photoPath) {
      setPhotoUrl(null);
      return;
    }
    let alive = true;
    void recipePhotoUrls([photoPath]).then(
      (u) => alive && setPhotoUrl(u[photoPath] ?? null),
    );
    return () => {
      alive = false;
    };
  }, [photoPath]);

  const [cardOpen, setCardOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  // What "which meal?" will log: 1 serving, or the amount picked in the sheet. The meal card opens once the sheet has gone.
  const quantity = useRef(1);
  const mealNext = useRef(false);
  const [descOpen, setDescOpen] = useState(false);
  const [descLong, setDescLong] = useState(false);
  // The name's widest word and the width the name has in its card: the name shrinks until that word fits (nameFit).
  const [nameWord, setNameWord] = useState<number | null>(null);
  const [nameWidth, setNameWidth] = useState<number | null>(null);
  const fit = nameFit(nameWord, nameWidth);
  // Servings to prepare: null = what the recipe makes. Never saved; a new visit starts over.
  const [cookPicked, setCookPicked] = useState<number | null>(null);
  const cook = recipe ? (cookPicked ?? startCook(recipe.yieldServings)) : 0;
  const [busy, setBusy] = useState(false);
  const adding = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const addKey = useRef<{ for: string; key: string } | null>(null);
  const lastAdd = useRef<{ type: DefaultMeal; servings: number } | null>(null);

  // The shopping list: the badge's count, the servings this recipe is on the list with, and adding it.
  const shoppingCount = useShoppingCount();
  const { savedServings, add: addToList } = useRecipeOnList(recipeId ?? '');
  const onList = entryButtonState(savedServings, cook) === 'on_list';
  const listing = useRef(false);
  const [listBusy, setListBusy] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const toastId = useRef(0);
  const [added, setAdded] = useState<{ id: number; message: string } | null>(null);

  async function shop() {
    if (onList) {
      router.push(SHOPPING_LIST_ROUTE);
      return;
    }
    if (listing.current) return;
    listing.current = true;
    setListBusy(true);
    setListError(null);
    setAdded(null);
    const result = await addToList(cook);
    if ('error' in result) setListError(result.error);
    else setAdded({ id: ++toastId.current, message: addedToast(result.ingredients, cook) });
    listing.current = false;
    setListBusy(false);
  }

  async function add(type: DefaultMeal, servings: number) {
    if (!recipe || !me || !workspaceId || adding.current)
      return;
    adding.current = true;
    lastAdd.current = { type, servings };
    setBusy(true);
    setError(null);
    const what = `${recipe.versionId}|${servings}`;
    if (addKey.current?.for !== what)
      addKey.current = { for: what, key: randomUUID() };
    try {
      const mealId = await addFoodToDayWithRetry(
        {
          workspaceId,
          mealRefs: (d) => fetchMealRefs(me, workspaceId, d),
          add: addFoodToMeal,
        },
        type,
        day,
        {
          versionId: recipe.versionId,
          servingLabel: '1 serving',
          quantity: servings,
          key: addKey.current.key,
          recipe: true,
        },
        { isTransient: (e) => e instanceof FoodCallError && e.offline, newId: randomUUID },
      );
      setCardOpen(false);
      tapHaptic();
      await food?.loadDay(day);
      router.dismissAll();
      router.push({ pathname: '/food/meal', params: { id: mealId } });
    } catch (e) {
      setCardOpen(false);
      setError(
        foodErrorMessage(
          e instanceof FoodCallError ? e.code : null,
          e instanceof FoodCallError && e.noSignal,
        ),
      );
    } finally {
      adding.current = false;
      setBusy(false);
    }
  }

  const sharing = useRecipeSharing(recipe, me);

  const mine = recipe?.ownerRole === 'client';
  // Once recipes can be shared (drawing v3): the coach's carry the "Coach" tag, and a copy I saved says whose it was.
  const shareOn = useCommunityRecipes();
  const coachTag = shareOn && !mine;
  const sourceLine = useSourceLine(shareOn && mine && recipe ? recipe.id : null);
  const steps = recipe ? recipeStepRuns(recipe.howTo, recipe.howToMarks) : [];
  const one = recipe ? scaledNumbers(recipe, 1) : null;
  const look = recipePageLook(scheme);
  const time = recipe ? recipeTotalTimeLine(recipe.prepMinutes, recipe.cookMinutes) : null;
  // At large text the link ends the page instead: pinned, it and the button covered half the screen.
  const logOther = (
    <Pressable
      testID="recipe-log-other"
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      hitSlop={4}
      onPress={() => setSheetOpen(true)}
      style={({ pressed }) => [styles.other, large && styles.endRow, pressed && { opacity: pressedOpacity }]}
    >
      <Text style={[font(800, 13), styles.otherText]}>Log a different amount</Text>
    </Pressable>
  );
  return (
    <Screen
      toast={sharing.toast}
      footerLine={false}
      footer={
        recipe ? (
          <View style={styles.foot}>
            {/* The page fades out above the foot (drawn), instead of ending at a hairline. */}
            <View pointerEvents="none" style={[styles.fade, { backgroundImage: look.fade }]} />
            {/* Just after adding to the list, its toast stands where the link is (drawn). */}
            <View style={added ? styles.toast : undefined}>
              <UndoToast
                link
                id={added?.id ?? 0}
                message={added?.message ?? null}
                action="See list"
                testID="recipe-added-toast"
                undoTestID="recipe-added-see"
                onUndo={() => {
                  setAdded(null);
                  router.push(SHOPPING_LIST_ROUTE);
                }}
                onHide={() => setAdded(null)}
              />
            </View>
            {large || added ? null : logOther}
            <Button
              title={busy ? 'Logging…' : logLabel(1)}
              onPress={() => {
                quantity.current = 1;
                setCardOpen(true);
              }}
              disabled={busy}
              testID="recipe-log"
              oneLine
            />
          </View>
        ) : undefined
      }
    >
      {/* One column, 14 apart as drawn (the screen's own gap is 24). */}
      {/* One column, 12 apart as drawn (the screen's own gap is 24). */}
      <View style={styles.page} testID="recipe-page">
      <View style={styles.top}>
        <BackButton
          testID="recipe-back"
          accessibilityLabel="Back"
          fallback="/recipes"
        />
        <Text style={[font(800, 15), styles.flex]}>Recipes</Text>
        {recipe ? <ShoppingListButton testID="recipe-shopping-list" accent count={shoppingCount} /> : null}
        {recipe ? (
          <RoundButton
            onPress={() => toggleStar(recipe.id)}
            accessibilityLabel={recipeStarLabel(favourites.has(recipe.id))}
            accessibilityState={{ selected: favourites.has(recipe.id) }}
            testID="recipe-star"
          >
            <StarIcon filled={favourites.has(recipe.id)} />
          </RoundButton>
        ) : null}
      </View>

      {!recipe ? (
        status === 'loading' ? (
          <View style={styles.center} testID="recipe-loading">
            <ActivityIndicator color={palette.text2} />
          </View>
        ) : (
          <View style={styles.center}>
            <ErrorText testID="recipe-missing" code="recipe_not_found">
              {status === 'ready'
                ? "Couldn't find that recipe. Your coach may have stopped sharing it."
                : "Couldn't open that recipe. Please try again."}
            </ErrorText>
            {status !== 'ready' ? (
              <Button
                title="Try again"
                onPress={() => void reload()}
                testID="recipe-retry"
              />
            ) : null}
          </View>
        )
      ) : (
        <>
          {recipe.photo ? (
            <View style={styles.hero}>
              {photoUrl ? (
                <Image
                  source={{ uri: photoUrl }}
                  style={StyleSheet.absoluteFill}
                  resizeMode="cover"
                  accessibilityIgnoresInvertColors
                  accessibilityLabel={`Photo of ${recipe.name}`}
                />
              ) : null}
            </View>
          ) : null}
          <Card variant="l1" testID="recipe-hero" style={look.hero}>
            {coachTag ? (
              <RecipeTag kind="coach" label="Coach" />
            ) : (
              <View style={styles.from} testID="recipe-from">
                {mine ? null : <PersonIcon color={palette.accentText} />}
                <Text style={[foodText.overline, styles.fromText]}>{mine ? 'Your recipe' : 'From your coach'}</Text>
              </View>
            )}
            {/* Measures the name's words, one to a line on a line wide enough for any word. Never shown, read out or tapped. */}
            <View style={styles.nameMeasure} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
              <Text
                style={[foodText.title, styles.nameMeasureText]}
                onTextLayout={(e) => setNameWord(e.nativeEvent.lines.reduce((w, l) => Math.max(w, l.width), 0))}
                testID="recipe-name-measure"
              >
                {nameWords(recipe.name).join('\n')}
              </Text>
            </View>
            <Text
              style={[foodText.title, fit < 1 && { fontSize: foodText.title.fontSize * fit, lineHeight: foodText.title.lineHeight * fit }]}
              onLayout={(e) => setNameWidth(e.nativeEvent.layout.width)}
              accessibilityRole="header"
              testID="recipe-name"
            >
              {recipe.name}
            </Text>
            {recipe.description ? (
              <View style={styles.description}>
                {/* Counts the description's lines. The one below is cut to two lines, and iOS reports only the lines it draws. */}
                <Text
                  style={[font(500, 13.5), styles.descriptionText, styles.measure]}
                  onTextLayout={(e) => setDescLong(descriptionIsLong(e.nativeEvent.lines.length))}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  pointerEvents="none"
                  testID="recipe-description-measure"
                >
                  {recipe.description}
                </Text>
                <Text style={[font(500, 13.5), styles.descriptionText, foodText.muted]} numberOfLines={descOpen ? undefined : DESCRIPTION_LINES} testID="recipe-description">
                  {recipe.description}
                </Text>
                {descLong ? (
                  <TextButton
                    title={descOpen ? 'See less' : 'See more'}
                    align="start"
                    onPress={() => setDescOpen((o) => !o)}
                    testID="recipe-description-toggle"
                  />
                ) : null}
              </View>
            ) : null}
            <View style={styles.meta}>
              {time ? (
                <>
                  <ClockIcon size={15} color={palette.text} />
                  <Text style={font(700, 13.5)} testID="recipe-times">
                    {time}
                  </Text>
                  <View style={styles.dot} />
                </>
              ) : null}
              <Text style={font(700, 13.5)}>{makesLine(recipe.yieldServings)}</Text>
            </View>
            {recipe.categories.length > 0 ? (
              <View style={styles.pills}>
                <CategoryChips categories={recipe.categories} outlined page />
              </View>
            ) : null}
            {sourceLine ? (
              <View style={styles.source} testID="recipe-source">
                <PeopleIcon size={16} color={palette.text2} />
                <Text style={[font(700, 13), foodText.muted, styles.flex]}>{sourceLine}</Text>
              </View>
            ) : null}
            {sharing.row}
          </Card>

          {error ? (
            <View style={styles.gap4}>
              <ErrorText testID="recipe-log-error" code="food_add_failed">
                {error}
              </ErrorText>
              <Button
                title="Try again"
                onPress={() => lastAdd.current && void add(lastAdd.current.type, lastAdd.current.servings)}
                disabled={busy}
                testID="recipe-log-retry"
              />
            </View>
          ) : null}

          {one ? <RecipeNutritionCard kcal={one.kcal} protein={one.protein} carbs={one.carbs} fat={one.fat} micros={recipe.microRows} /> : null}

          <PrepareServings gramsPerServing={recipe.gramsPerServing} cook={cook} onStep={(d) => setCookPicked(stepCook(cook, d))} />

          <View style={styles.gap4}>
            <RecipeShoppingButton onList={onList} disabled={listBusy} onPress={() => void shop()} />
            {listError ? (
              <ErrorText testID="recipe-shopping-error" code="shopping_list_save_failed">
                {listError}
              </ErrorText>
            ) : null}
          </View>

          {ingredients && ingredients.length > 0 ? (
            <View style={styles.group} testID="recipe-ingredients">
              <Text style={[foodText.overline, styles.label]} accessibilityRole="header" testID="recipe-ingredients-title">
                {ingredientsTitle(cook)}
              </Text>
              <Card variant="l1" testID="recipe-ingredients-card" style={styles.list}>
              {ingredients.map((i, k) => {
                const amountLine = cookAmountLine(i.grams, cook, recipe.yieldServings);
                return (
                <Fragment key={i.id}>
                  {k > 0 ? <View style={styles.divider} /> : null}
                  <View style={[styles.ingRow, stackWhenLarge(large), large && styles.ingStacked]}>
                    <Text style={[font(500, 14), styles.flex, stackedFill(large)]}>
                      {breakLongWords(i.brand ? `${i.name} (${i.brand})` : i.name, fontScale)}
                    </Text>
                    <Text style={[font(800, 14), styles.num, amountLine.changed && styles.changed]}>
                      {amountLine.text}
                    </Text>
                  </View>
                </Fragment>
                );
              })}
              </Card>
            </View>
          ) : null}

          {steps.length > 0 ? (
            <View style={styles.group} testID="recipe-how-to">
              <Text style={[foodText.overline, styles.label]} accessibilityRole="header">
                How to make it
              </Text>
              <Card variant="l1" testID="recipe-steps-card" style={[styles.steps, stacked?.list]}>
              {steps.map((s, i) => (
                <View key={i} style={[styles.stepRow, stacked?.row]}>
                  <View style={[styles.stepDot, stepDotSize(fontScale)]}>
                    <Text style={[font(800, 13), styles.num]} maxFontSizeMultiplier={STEP_NUMBER_MAX_SCALE}>{i + 1}</Text>
                  </View>
                  <Text style={[font(500, 16), styles.stepText, stacked?.text]}>
                    {s.map((r, k) => (r.bold || r.italic ? <Text key={k} style={runFont(r, 16)}>{breakLongWords(r.text, fontScale)}</Text> : breakLongWords(r.text, fontScale)))}
                  </Text>
                </View>
              ))}
              </Card>
            </View>
          ) : null}

          {recipe.notes ? (
            <Card variant="l1" accent style={[styles.notes, { backgroundImage: accentWashImage(scheme) }]} testID="recipe-notes">
              <Text style={font(800, 16)} accessibilityRole="header">
                Notes
              </Text>
              <Text style={[font(500, 15), styles.notesText]}>{breakLongWords(recipe.notes, fontScale)}</Text>
            </Card>
          ) : null}

          {mine ? (
            <Pressable
              testID="recipe-edit"
              accessibilityRole="button"
              hitSlop={4}
              onPress={() =>
                router.push({
                  pathname: '/recipes/edit',
                  params: { id: recipe.id },
                })
              }
              style={({ pressed }) => [styles.edit, large && styles.endRow, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[font(800, 15), styles.editText]}>Edit recipe</Text>
            </Pressable>
          ) : null}
          {large ? logOther : null}
        </>
      )}
      </View>
      <AddToCard
        visible={cardOpen}
        suggested={suggestedMealForDate(new Date())}
        disabled={busy}
        onPick={(m) => void add(m, quantity.current)}
        onClose={() => setCardOpen(false)}
      />
      {sharing.sheet}
      {recipe ? (
        <RecipeAmountSheet
          visible={sheetOpen}
          recipe={recipe}
          onClose={() => setSheetOpen(false)}
          onLog={(picked) => {
            quantity.current = picked;
            mealNext.current = true;
            setSheetOpen(false);
          }}
          onDismiss={() => {
            if (!mealNext.current) return;
            mealNext.current = false;
            setCardOpen(true);
          }}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  center: { alignItems: 'center', gap: 12, paddingVertical: 40 },
  hero: {
    height: 180,
    borderRadius: radius.card,
    overflow: 'hidden',
    backgroundColor: palette.fill,
  },
  gap4: { gap: 6 },
  from: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  fromText: { color: palette.accentText, flexShrink: 1 },
  description: { marginTop: 4, gap: 4 },
  descriptionText: { lineHeight: 18 },
  measure: { position: 'absolute', left: 0, right: 0, opacity: 0 },
  nameMeasure: { position: 'absolute', left: 0, top: 0, width: 4000, opacity: 0 },
  nameMeasureText: { alignSelf: 'flex-start' },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  dot: { width: 4, height: 4, borderRadius: 2, marginHorizontal: 4, backgroundColor: palette.text },
  pills: { marginTop: 10 },
  // Every card's words start at the same left edge (20).
  notes: { gap: 6, paddingLeft: 20 },
  notesText: { lineHeight: 22 },
  source: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // The drawing's link: bold accent words, no underline; 44 pt tall to tap.
  // Its 20 pt line sits 18 under the card above and 20 over the button bar (drawn), so the 44 pt box reaches into both gaps.
  edit: { alignSelf: 'center', minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', marginTop: -8, marginBottom: -16 },
  editText: { color: palette.copperText, lineHeight: 20 },
  // A label sits 16 after what is above it (12 + 4) and 8 over its own card.
  group: { gap: 8, marginTop: 4 },
  label: { marginHorizontal: 2 },
  page: { gap: 12 },
  list: { gap: 0, paddingVertical: 0, paddingLeft: 20, paddingRight: 18 },
  steps: { gap: 10, paddingLeft: 20 },
  // Sans, lining digits (owner v43): numbers never use the serif (the drawn calorie number is the one exception).
  changed: { color: palette.copperText },
  num: { fontVariant: ['lining-nums', 'tabular-nums'] },
  ingRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  // Large text: the grams sit close under their name, with air before the next ingredient.
  ingStacked: { gap: 2, paddingVertical: 8 },
  divider: { height: 1, backgroundColor: palette.divider },
  stepRow: { flexDirection: 'row', gap: 12 },
  stepDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: palette.fill,
    borderWidth: 1,
    borderColor: palette.divider,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { flex: 1, lineHeight: 22, paddingTop: 2 },
  foot: { width: '100%', maxWidth: contentMaxWidth },
  fade: { position: 'absolute', left: -16, right: -16, bottom: '100%', marginBottom: 12, height: 26 },
  toast: { marginBottom: 10 },
  // The drawn link: underlined accent words 10 over the button, in a 44 pt box.
  other: { alignSelf: 'center', minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', marginTop: -10, marginBottom: -4 },
  otherText: { color: palette.accentText, textDecorationLine: 'underline' },
  // At large text both end the page, one under the other: no pulling together, the column's own gap between them.
  endRow: { marginTop: 0, marginBottom: 0 },
});
