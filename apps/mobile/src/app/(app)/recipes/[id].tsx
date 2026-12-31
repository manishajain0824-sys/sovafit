import { randomUUID } from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Fragment, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  IsoDateSchema,
  amountText,
  foodErrorMessage,
  localToday,
  parseAmount,
  recipeMetaLine,
  suggestedMealForDate,
  type DefaultMeal,
} from '@caltracker/shared';
import { AddToCard } from '@/components/food/add-to-card';
import { CategoryChips } from '@/components/food/category-chips';
import { recipeStepRuns, recipeTimesLine } from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText, runFont } from '@/components/food/food-type';
import { StarIcon } from '@/components/food/icons';
import { PeopleIcon } from '@/components/coach/icons';
import { RecipeTag } from '@/components/food/recipe-tag';
import { useRecipeSharing } from '@/components/food/recipe-sharing';
import { Button, Card, ErrorText, Screen, TextButton } from '@/components/ui';
import { accentWashImage } from '@/components/ui/painter-style';
import { BackButton, RoundButton } from '@/components/ui/nav-buttons';
import { tapHaptic } from '@/lib/log-notifications';
import { addFoodToDayWithRetry } from '@/lib/add-food-flow';
import {
  FoodCallError,
  addFoodToMeal,
  fetchMealRefs,
} from '@/lib/food-items-api';
import { numericInputProps } from '@/lib/numeric-keyboard';
import {
  fetchRecipeIngredients,
  recipePhotoUrls,
  type RecipeIngredientRow,
} from '@/lib/recipes-api';
import {
  logLabel,
  makesLine,
  recipeStarLabel,
  scaledNumbers,
  servingsBoxWidth,
  servingLine,
  stepServings,
  totalLine,
  DESCRIPTION_LINES,
  descriptionIsLong,
  nameFit,
  nameWords,
} from '@/lib/recipes-logic';
import { isLargeText, STEP_NUMBER_MAX_SCALE, stepDotSize, stepLayout, TITLE_MAX_SCALE } from '@/lib/large-text';
import { useRecipes } from '@/lib/use-recipes';
import { useCommunityRecipes } from '@/lib/use-new-stickers';
import { useSourceLine } from '@/lib/use-source-line';
import { useSession } from '@/lib/session';
import { useFood } from '@/lib/use-food';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * One recipe (mockup 6, right): photo, name, who made it, "How many servings?" with a stepper (half steps), a big kcal
 * card and Protein / Carbs / Fat cards for that amount, the whole weight, the ingredients (clients see them on coach
 * recipes) and "How to make it". "Log N servings" asks which meal, then logs the recipe's current version (the server
 * works out the numbers, so a later edit never changes what was logged).
 */
export default function RecipeDetailScreen() {
  const router = useRouter();
  const { scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  // Large text: each step's number sits above its words (null at normal sizes, where the styles below stay as drawn).
  const stacked = stepLayout(fontScale);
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

  const [servingsText, setServingsText] = useState(amountText(1));
  const servings = parseAmount(servingsText);
  const shown =
    recipe && servings !== null ? scaledNumbers(recipe, servings) : null;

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
  const [descOpen, setDescOpen] = useState(false);
  const [descLong, setDescLong] = useState(false);
  // The name's widest word and the width the name has in its card: the name shrinks until that word fits (nameFit).
  const [nameWord, setNameWord] = useState<number | null>(null);
  const [nameWidth, setNameWidth] = useState<number | null>(null);
  const fit = nameFit(nameWord, nameWidth);
  const [busy, setBusy] = useState(false);
  const adding = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const addKey = useRef<{ for: string; key: string } | null>(null);
  const lastType = useRef<DefaultMeal | null>(null);

  async function add(type: DefaultMeal) {
    if (!recipe || servings === null || !me || !workspaceId || adding.current)
      return;
    adding.current = true;
    lastType.current = type;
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
        { isTransient: (e) => e instanceof FoodCallError && e.offline },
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
  const canLog = !!recipe && servings !== null && !busy;
  return (
    <Screen
      toast={sharing.toast}
      footer={
        recipe ? (
          <Button
            title={
              busy
                ? 'Logging…'
                : servings === null
                  ? 'Log servings'
                  : logLabel(servings)
            }
            onPress={() => setCardOpen(true)}
            disabled={!canLog}
            testID="recipe-log"
          />
        ) : undefined
      }
    >
      {/* One column, 14 apart as drawn (the screen's own gap is 24). */}
      <View style={styles.page} testID="recipe-page">
      <View style={styles.top}>
        <BackButton
          testID="recipe-back"
          accessibilityLabel="Back"
          fallback="/recipes"
        />
        <Text style={[font(800, 15), styles.flex]}>Recipes</Text>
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
          <Card variant="hero" testID="recipe-hero" style={styles.gap4}>
            {coachTag ? <RecipeTag kind="coach" label="Coach" /> : null}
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
              <View style={styles.gap4}>
                {/* Counts the description's lines. The one below is cut to two lines, and iOS reports only the lines it draws. */}
                <Text
                  style={[font(500, 15), styles.measure]}
                  onTextLayout={(e) => setDescLong(descriptionIsLong(e.nativeEvent.lines.length))}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  pointerEvents="none"
                  testID="recipe-description-measure"
                >
                  {recipe.description}
                </Text>
                <Text style={[font(500, 15), foodText.muted]} numberOfLines={descOpen ? undefined : DESCRIPTION_LINES} testID="recipe-description">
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
            <View style={styles.sub}>
              {coachTag ? null : (
                <View style={[styles.chip, styles.chipEdge]}>
                  <Text style={font(800, 12)}>
                    {mine ? 'Mine' : 'From coach'}
                  </Text>
                </View>
              )}
              <Text style={[font(500, 14), foodText.muted]}>
                {makesLine(recipe.yieldServings)}
              </Text>
            </View>
            <CategoryChips categories={recipe.categories} outlined />
            {recipeTimesLine(recipe.prepMinutes, recipe.cookMinutes) ? (
              <Text style={[font(500, 14), foodText.muted]} testID="recipe-times">
                {recipeTimesLine(recipe.prepMinutes, recipe.cookMinutes)}
              </Text>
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
                onPress={() => lastType.current && void add(lastType.current)}
                disabled={busy}
                testID="recipe-log-retry"
              />
            </View>
          ) : null}

          <Card variant="row" testID="recipe-servings-card" style={[styles.servRow, { backgroundImage: accentWashImage(scheme) }]}>
              <View style={[styles.flex, large && styles.servWordsLarge]}>
                <Text style={font(800, 16)}>How many servings?</Text>
                <Text
                  style={[font(500, 13), foodText.muted]}
                  testID="recipe-serving-line"
                >
                  {servingLine(recipe.gramsPerServing)}
                </Text>
              </View>
              <View style={styles.stepper}>
                <Pressable
                  onPress={() =>
                    setServingsText(String(stepServings(servings ?? 0, -1)))
                  }
                  accessibilityRole="button"
                  accessibilityLabel="Fewer servings"
                  testID="recipe-less"
                  style={({ pressed }) => [
                    styles.step,
                    pressed && { opacity: pressedOpacity },
                  ]}
                >
                  <Text style={font(800, 24)} maxFontSizeMultiplier={TITLE_MAX_SCALE}>−</Text>
                </Pressable>
                <FoodInput
                  testID="recipe-servings"
                  accessibilityLabel="Servings"
                  value={servingsText}
                  onChangeText={setServingsText}
                  {...numericInputProps(
                    'decimal',
                    Platform.OS === 'ios' && Platform.isPad,
                  )}
                  wrapStyle={{ width: servingsBoxWidth(servingsText, fontScale) }}
                  style={[font(800, 22), styles.amount]}
                />
                <Pressable
                  onPress={() =>
                    setServingsText(String(stepServings(servings ?? 0, 1)))
                  }
                  accessibilityRole="button"
                  accessibilityLabel="More servings"
                  testID="recipe-more"
                  style={({ pressed }) => [
                    styles.step,
                    pressed && { opacity: pressedOpacity },
                  ]}
                >
                  <Text style={font(800, 24)} maxFontSizeMultiplier={TITLE_MAX_SCALE}>+</Text>
                </Pressable>
              </View>
          </Card>

          <Card
            variant="l1"
            testID="recipe-kcal-card"
            style={styles.kcal}
          >
            <Text
              style={[font(800, 30), styles.kcalNum]}
              testID="recipe-kcal"
              accessibilityLabel={shown ? `${shown.kcal} kilocalories` : undefined}
            >
              {shown ? `${shown.kcal} kcal` : '— kcal'}
            </Text>
            <Text style={[font(500, 13), foodText.muted]}>
              {recipeMetaLine(recipe.perServing)}
            </Text>
          </Card>
          <View style={styles.macros}>
            {(
              [
                ['Protein', shown?.protein],
                ['Carbs', shown?.carbs],
                ['Fat', shown?.fat],
              ] as const
            ).map(([label, v]) => (
              <Card
                key={label}
                variant="tile"
                style={styles.macro}
                testID={`recipe-macro-${label.toLowerCase()}`}
              >
                <Text style={[font(800, 19), styles.num]}>
                  {v === undefined ? '—' : `${v} g`}
                </Text>
                <Text style={[font(500, 13), foodText.muted]}>{label}</Text>
              </Card>
            ))}
          </View>
          {shown ? (
            <Text
              style={[font(500, 14), foodText.muted, styles.label, styles.total]}
              testID="recipe-total-line"
            >
              {totalLine(shown.grams)}
            </Text>
          ) : null}

          {ingredients && ingredients.length > 0 ? (
            <View style={styles.group} testID="recipe-ingredients">
              <Text style={[foodText.overline, styles.label]} accessibilityRole="header">
                Ingredients
              </Text>
              <Card variant="l1" style={styles.list}>
              {ingredients.map((i, k) => (
                <Fragment key={i.id}>
                  {k > 0 ? <View style={styles.divider} /> : null}
                  <View style={styles.ingRow}>
                    <Text style={[font(500, 16), styles.flex]}>
                      {i.brand ? `${i.name} (${i.brand})` : i.name}
                    </Text>
                    <Text style={[font(800, 16), styles.num]}>
                      {Math.round(i.grams)} g
                    </Text>
                  </View>
                </Fragment>
              ))}
              </Card>
            </View>
          ) : null}

          {steps.length > 0 ? (
            <View style={styles.group} testID="recipe-how-to">
              <Text style={[foodText.overline, styles.label]} accessibilityRole="header">
                How to make it
              </Text>
              <Card variant="l1" style={[styles.steps, stacked?.list]}>
              {steps.map((s, i) => (
                <View key={i} style={[styles.stepRow, stacked?.row]}>
                  <View style={[styles.stepDot, stepDotSize(fontScale)]}>
                    <Text style={[font(800, 13), styles.num]} maxFontSizeMultiplier={STEP_NUMBER_MAX_SCALE}>{i + 1}</Text>
                  </View>
                  <Text style={[font(500, 16), styles.stepText, stacked?.text]}>
                    {s.map((r, k) => (r.bold || r.italic ? <Text key={k} style={runFont(r, 16)}>{r.text}</Text> : r.text))}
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
              <Text style={[font(500, 15), styles.notesText]}>{recipe.notes}</Text>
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
              style={({ pressed }) => [styles.edit, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[font(800, 15), styles.editText]}>Edit recipe</Text>
            </Pressable>
          ) : null}
        </>
      )}
      </View>
      <AddToCard
        visible={cardOpen}
        suggested={suggestedMealForDate(new Date())}
        disabled={busy}
        onPick={(m) => void add(m)}
        onClose={() => setCardOpen(false)}
      />
      {sharing.sheet}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  center: { alignItems: 'center', gap: 12, paddingVertical: 40 },
  hero: {
    height: 180,
    borderRadius: radius.card,
    overflow: 'hidden',
    backgroundColor: palette.fill,
  },
  gap4: { gap: 6 },
  measure: { position: 'absolute', left: 0, right: 0, opacity: 0 },
  nameMeasure: { position: 'absolute', left: 0, top: 0, width: 4000, opacity: 0 },
  nameMeasureText: { alignSelf: 'flex-start' },
  notes: { gap: 6 },
  notesText: { lineHeight: 22 },
  sub: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  chip: {
    minHeight: 26,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: palette.fill,
    justifyContent: 'center',
  },
  // The page's pills carry a hairline (approved drawing, 24 Dec 2026).
  source: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipEdge: { borderWidth: 1, borderColor: palette.divider },
  // The drawing's link: bold accent words, no underline; 44 pt tall to tap.
  // Its 20 pt line sits 18 under the card above and 20 over the button bar (drawn), so the 44 pt box reaches into both gaps.
  edit: { alignSelf: 'center', minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', marginTop: -8, marginBottom: -16 },
  editText: { color: palette.copperText, lineHeight: 20 },
  kcal: { gap: 4 },
  kcalNum: { lineHeight: 36, fontVariant: ['lining-nums', 'tabular-nums'] },
  // The accent line sits in the first 16 px: the words start clear of it.
  servRow: { flexWrap: 'wrap', gap: 12, padding: 14, paddingLeft: 18 },
  // At the largest text the words take the whole line and the stepper goes under them (beside it they broke mid-word).
  servWordsLarge: { flexBasis: '100%' },
  // A label sits 18 after what is above it (14 + 4) and 8 over its own card.
  group: { gap: 8, marginTop: 4 },
  label: { marginHorizontal: 4 },
  // 10 under the tiles.
  total: { marginTop: -4 },
  page: { gap: 14 },
  list: { gap: 0, paddingVertical: 4 },
  steps: { gap: 10 },
  // No gap: the servings box itself keeps the number 14 px from each button (servingsBoxWidth).
  stepper: { flexDirection: 'row', alignItems: 'center' },
  step: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: palette.card,
    borderWidth: 1.5,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amount: { textAlign: 'center', minHeight: 44, padding: 0 },
  // Sans, lining digits (owner v43): numbers never use the serif.
  num: { fontVariant: ['lining-nums', 'tabular-nums'] },
  macros: { flexDirection: 'row', gap: 10 },
  macro: { flex: 1, gap: 2, paddingBottom: 16 },
  ingRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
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
});
