import { cardLevels } from '@caltracker/design-tokens';
import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Image, Keyboard, Platform, Pressable, StyleSheet, Text, View, type TextInputProps } from 'react-native';
import {
  MAX_RECIPE_CATEGORIES,
  RECIPE_LIMITS,
  amountText,
  emptyRecipeForm,
  firstRecipeProblem,
  foodErrorMessage,
  ingredientGrams,
  parseAmount,
  recipeDraftTotals,
  recipeMetaLine,
  scaleNutrients,
  servingDisplay,
  toggleRecipeCategory,
  type RecipeForm,
  type RecipeFormIngredient,
  type RecipePhoto,
  type RecipeStep,
} from '@caltracker/shared';
import { CategoryToggles } from '@/components/food/category-chips';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { CameraIcon, CloseIcon, MoreIcon } from '@/components/food/icons';
import { RecipeEditorTitle, RecipePages, RecipeStepButtons, RecipeStepper, useRecipePager } from '@/components/food/recipe-steps';
import { Button, Card, ErrorText, Screen, TextField } from '@/components/ui';
import { MenuSheet } from '@/components/ui/menu-sheet';
import { BackButton } from '@/components/ui/nav-buttons';
import type { ScreenScroll } from '@/components/ui/screen';
import { PhotoError, compressRecipePhoto, type CompressedRecipePhoto } from '@/lib/compress-photo';
import { FoodCallError } from '@/lib/food-items-api';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { setPendingIngredient, takePendingIngredient, withIngredient } from '@/lib/recipe-draft';
import { deleteMyRecipe, fetchIngredientFoods, fetchRecipeIngredients, recipePhotoUrls, saveMyRecipe, uploadRecipePhoto } from '@/lib/recipes-api';
import { formFromRecipe } from '@/lib/recipes-logic';
import { useRecipes } from '@/lib/use-recipes';
import { useSession } from '@/lib/session';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * Recipe Editor: build or change my own recipe in three steps (MJ, 24 Dec 2026). 1 Details: photo (shrunk on the phone to
 * fit the 200 KB limit), name, description, servings, times, categories. 2 Ingredients (each picked on Add food, then its
 * amount) with the per-serving numbers as they change. 3 Instructions. The steps share one form, so moving between them
 * never loses or blocks anything; Save goes to the first step with something missing and names it.
 * Saving makes a new version; meals already logged keep their numbers.
 */
export default function RecipeEditScreen() {
  const router = useRouter();
  const { lift, scheme } = useTheme();
  const { session, workspace } = useSession();
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const params = useLocalSearchParams<{ id?: string }>();
  const { recipes } = useRecipes();
  const existing = params.id ? (recipes.find((r) => r.id === params.id && r.ownerRole === 'client') ?? null) : null;
  const [recipeId] = useState(() => params.id ?? randomUUID());

  const [form, setForm] = useState<RecipeForm>(emptyRecipeForm);
  const [loaded, setLoaded] = useState(!params.id);
  const [stored, setStored] = useState<RecipePhoto | null>(null);
  const [storedUrl, setStoredUrl] = useState<string | null>(null);
  const [picked, setPicked] = useState<CompressedRecipePhoto | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const scroll = useRef<ScreenScroll>(null);
  const pager = useRecipePager(scroll);
  const { goTo, held } = pager;
  // An error is drawn at the top: bring it into view from wherever Save or the photo was tapped.
  useEffect(() => {
    if (error) scroll.current?.toTop();
  }, [error]);
  // While typing, a sideways drag in a text box moves the cursor, never the page.
  const typing: TextInputProps = {
    onTouchStart: () => (held.current = Keyboard.isVisible()),
    onTouchEnd: () => (held.current = false),
    onTouchCancel: () => (held.current = false),
  };

  // Open an existing recipe once: its fields, its photo and the foods behind its ingredient lines.
  const existingId = existing?.id ?? null;
  useEffect(() => {
    if (!existing || loaded) return;
    let alive = true;
    void (async () => {
      try {
        const rows = await fetchRecipeIngredients(existing.id);
        const foods = await fetchIngredientFoods(rows.map((r) => r.foodVersionId));
        const ingredients: RecipeFormIngredient[] = rows.flatMap((r) => {
          const f = foods.get(r.foodVersionId);
          return f ? [{ foodVersionId: r.foodVersionId, snapshot: f.snapshot, servingLabel: r.servingLabel, quantity: r.quantity }] : [];
        });
        if (!alive) return;
        setForm(formFromRecipe(existing, ingredients));
        setStored(existing.photo);
        setLoaded(true);
        if (existing.photo) void recipePhotoUrls([existing.photo.path]).then((u) => alive && setStoredUrl(u[existing.photo!.path] ?? null));
      } catch {
        if (alive) setError("Couldn't open that recipe. Please try again.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [existingId, loaded]);

  // An ingredient picked on Add food arrives here when this screen is shown again.
  useFocusEffect(
    useCallback(() => {
      const next = takePendingIngredient();
      if (next) setForm((f) => ({ ...f, ingredients: withIngredient(f.ingredients, next) }));
    }, []),
  );
  useEffect(() => () => setPendingIngredient(null), []);

  const patch = (p: Partial<RecipeForm>) => setForm((f) => ({ ...f, ...p }));
  const setQuantity = (index: number, text: string) => {
    const q = parseAmount(text);
    if (q !== null) setForm((f) => ({ ...f, ingredients: f.ingredients.map((l, i) => (i === index ? { ...l, quantity: q } : l)) }));
  };
  const totals = recipeDraftTotals(form);

  async function pickPhoto() {
    setError(null);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      const asset = res.canceled ? undefined : res.assets[0];
      if (!asset) return;
      setPicked(await compressRecipePhoto({ uri: asset.uri, width: asset.width, height: asset.height }));
      setRemovePhoto(false);
    } catch (e) {
      setError(e instanceof PhotoError ? e.message : "Couldn't prepare that photo. Please try another.");
    }
  }

  async function save() {
    if (busy || !workspaceId) return;
    const problem = firstRecipeProblem(form);
    if (problem) {
      setError(problem.message);
      goTo(problem.step);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let photo: RecipePhoto | null = removePhoto ? null : stored;
      if (picked) photo = await uploadRecipePhoto(workspaceId, recipeId, picked);
      const before = stored ? [stored.path, stored.thumbPath] : [];
      const keep = new Set(photo ? [photo.path, photo.thumbPath] : []);
      await saveMyRecipe({
        workspaceId,
        id: recipeId,
        fields: { ...form, ingredients: form.ingredients.map(({ foodVersionId, servingLabel, quantity }) => ({ foodVersionId, servingLabel, quantity })) },
        photo,
        dropPaths: before.filter((p) => !keep.has(p)),
      });
      router.back();
    } catch (e) {
      if (e instanceof PhotoError) setError(e.message);
      else if (e instanceof FoodCallError) setError(e.code === '54000' ? 'You have reached the most recipes you can keep. Remove one to add another.' : foodErrorMessage(e.code, e.noSignal));
      else setError("Couldn't save the recipe. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function remove() {
    if (!workspaceId) return;
    Alert.alert('Remove this recipe?', 'Meals you already logged keep their numbers.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          setBusy(true);
          deleteMyRecipe(workspaceId, recipeId).then(
            () => router.dismissTo('/recipes'),
            () => {
              setBusy(false);
              setError("Couldn't remove the recipe. Please try again.");
            },
          );
        },
      },
    ]);
  }

  if (!me) return null;
  const shownPhoto = picked ? picked.fullUri : removePhoto ? null : storedUrl;
  const hasPhoto = picked !== null || (stored !== null && !removePhoto);
  const pad = Platform.OS === 'ios' && Platform.isPad;
  const details = (
    <>
      <Card variant="hero" style={styles.card}>
        <View style={styles.photoRow}>
          <Pressable
            onPress={() => void pickPhoto()}
            accessibilityRole="button"
            accessibilityLabel={hasPhoto ? 'Change photo' : 'Add photo, optional'}
            testID="recipe-photo"
            style={({ pressed }) => [styles.photoTap, pressed && { opacity: pressedOpacity }]}
          >
            <View style={[styles.photo, hasPhoto ? styles.photoSet : [styles.photoEmpty, { backgroundColor: cardLevels[scheme].nest }]]}>
              {shownPhoto ? <Image source={{ uri: shownPhoto }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : <CameraIcon size={22} color={palette.primary} />}
            </View>
            {hasPhoto ? null : (
              <View style={styles.flex}>
                <Text style={font(800, 15)}>Add photo</Text>
                <Text style={[font(500, 12.5), foodText.muted]}>Optional · compressed for you</Text>
              </View>
            )}
          </Pressable>
          {hasPhoto ? (
            <View style={styles.flex}>
              <Pressable onPress={() => void pickPhoto()} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={({ pressed }) => [styles.change, pressed && { opacity: pressedOpacity }]}>
                <Text style={font(800, 15)}>Change photo</Text>
              </Pressable>
              <Pressable
                onPress={() => (setPicked(null), setRemovePhoto(true))}
                accessibilityRole="button"
                testID="recipe-photo-remove"
                style={({ pressed }) => [styles.remove, pressed && { opacity: pressedOpacity }]}
              >
                <Text style={[font(700, 14), foodText.muted, styles.underline]}>Remove photo</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
        <Field label="Recipe name">
          <FoodInput
            {...typing}
            testID="recipe-name-input"
            accessibilityLabel="Recipe name"
            value={form.name}
            onChangeText={(name) => patch({ name })}
            maxLength={RECIPE_LIMITS.nameMax}
            autoCapitalize="sentences"
            style={[font(500, 15), styles.input]}
          />
        </Field>
        <Field label="Description" optional>
          <FoodInput
            {...typing}
            testID="recipe-description-input"
            accessibilityLabel="Description, optional"
            value={form.description}
            onChangeText={(description) => patch({ description })}
            maxLength={RECIPE_LIMITS.descriptionMax}
            autoCapitalize="sentences"
            multiline
            style={[font(500, 15), styles.input, styles.tall]}
          />
        </Field>
        <View style={styles.three}>
          <View style={styles.flex}>
            <Field label="Servings">
              <FoodInput {...typing} testID="recipe-yield-input" accessibilityLabel="Servings it makes" value={form.yieldServings} onChangeText={(yieldServings) => patch({ yieldServings })} {...numericInputProps('decimal', pad)} style={[font(500, 15), styles.input]} />
            </Field>
          </View>
          <View style={styles.flex}>
            <Field label="Prep">
              <FoodInput {...typing} testID="recipe-prep-input" accessibilityLabel="Prep time in minutes, optional" value={form.prepMinutes} onChangeText={(prepMinutes) => patch({ prepMinutes })} placeholder="min" {...numericInputProps('whole', pad)} style={[font(500, 15), styles.input]} />
            </Field>
          </View>
          <View style={styles.flex}>
            <Field label="Cook">
              <FoodInput {...typing} testID="recipe-cook-input" accessibilityLabel="Cook time in minutes, optional" value={form.cookMinutes} onChangeText={(cookMinutes) => patch({ cookMinutes })} placeholder="min" {...numericInputProps('whole', pad)} style={[font(500, 15), styles.input]} />
            </Field>
          </View>
        </View>
      </Card>
      <Card variant="l1" style={styles.card}>
        <Text style={font(800, 16)} accessibilityRole="header">
          Categories
        </Text>
        <CategoryToggles
          selected={form.categories}
          onToggle={(c) => patch({ categories: toggleRecipeCategory(form.categories, c) })}
          max={MAX_RECIPE_CATEGORIES}
          label="Categories"
          testIDPrefix="recipe-category"
        />
      </Card>
    </>
  );
  const ingredients = (
    <>
      <View style={styles.gap} testID="recipe-edit-ingredients">
        <Text style={foodText.overline} accessibilityRole="header">
          Ingredients
        </Text>
        {form.ingredients.map((ing, i) => {
          const grams = ingredientGrams(ing);
          const kcal = Math.round(scaleNutrients(ing.snapshot.per100g, grams).kcal);
          return (
            <View key={`${ing.foodVersionId}-${i}`} style={[styles.ing, lift()]} testID="recipe-ingredient">
              <View style={styles.flex}>
                <Text style={font(800, 15)} numberOfLines={2}>
                  {ing.snapshot.name}
                </Text>
                <Text style={[font(500, 13), foodText.muted]}>{`${servingDisplay(ing.servingLabel)} · ${Math.round(grams)} g · ${kcal} kcal`}</Text>
              </View>
              <FoodInput
                {...typing}
                testID={`recipe-ingredient-qty-${i}`}
                accessibilityLabel={`Amount of ${ing.snapshot.name}`}
                defaultValue={amountText(ing.quantity)}
                onChangeText={(t) => setQuantity(i, t)}
                {...numericInputProps('decimal', pad)}
                wrapStyle={styles.qtyWrap}
                style={[font(800, 16), styles.qty]}
              />
              <Pressable
                onPress={() => setForm((f) => ({ ...f, ingredients: f.ingredients.filter((_, k) => k !== i) }))}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${ing.snapshot.name}`}
                testID={`recipe-ingredient-remove-${i}`}
                hitSlop={4}
                style={({ pressed }) => [styles.round, pressed && { opacity: pressedOpacity }]}
              >
                <CloseIcon />
              </Pressable>
            </View>
          );
        })}
        <Button
          title="Add ingredient"
          variant="secondary"
          testID="recipe-add-ingredient"
          disabled={form.ingredients.length >= RECIPE_LIMITS.ingredientsMax}
          onPress={() => router.push({ pathname: '/food/search', params: { pick: 'recipe' } })}
        />
      </View>
      {totals ? (
        <View style={[styles.totals, lift()]} testID="recipe-edit-totals">
          <Text style={foodText.overline}>Per serving</Text>
          <Text style={[font(800, 28), styles.num]}>{Math.round(totals.perServing.kcal)} kcal</Text>
          <Text style={[font(500, 13), foodText.muted]}>{recipeMetaLine(totals.perServing)}</Text>
        </View>
      ) : null}
    </>
  );
  const instructions = <TextField {...typing} label="How to make it" value={form.howTo} onChangeText={(howTo) => patch({ howTo })} multiline maxLength={RECIPE_LIMITS.howToMax} testID="recipe-howto-input" autoCapitalize="sentences" />;

  const move = (step: RecipeStep) => {
    setError(null);
    goTo(step);
  };
  return (
    <View style={styles.flex} {...pager.handlers}>
      {/* From step 2 a swipe to the right goes to the step before, so it must not also close the editor. */}
      <Stack.Screen options={{ gestureEnabled: pager.step === 1 }} />
      <Screen
        scroll={scroll}
        header={
          <View style={styles.header}>
            <View style={styles.top}>
              <BackButton testID="recipe-edit-back" accessibilityLabel="Close the editor" fallback="/recipes" />
              <RecipeEditorTitle />
              {params.id ? (
                <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel="More" testID="recipe-more" style={({ pressed }) => [styles.round, lift('outline'), pressed && { opacity: pressedOpacity }]}>
                  <MoreIcon />
                </Pressable>
              ) : (
                <View style={styles.roundRoom} />
              )}
            </View>
            <RecipeStepper step={pager.step} onStep={move} />
          </View>
        }
        footer={<RecipeStepButtons step={pager.step} busy={busy} canSave={loaded} onStep={move} onSave={() => void save()} />}
        footerLine={false}
      >
        <MenuSheet
          title={menuOpen ? '' : null}
          items={[{ label: 'Remove recipe', icon: 'bin', testID: 'recipe-remove', destructive: true, onPress: remove }]}
          onClose={() => setMenuOpen(false)}
        />
        {error ? (
          <ErrorText testID="recipe-edit-error" code="recipe_save_failed">
            {error}
          </ErrorText>
        ) : null}
        <RecipePages pager={pager} pages={[details, ingredients, instructions]} />
      </Screen>
    </View>
  );
}

/** A label over its box, as drawn ("Description (optional)"). */
function Field({ label, optional = false, children }: { label: string; optional?: boolean; children: ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={font(800, 13)}>
        {label}
        {optional ? <Text style={[font(500, 13), foodText.muted]}> (optional)</Text> : null}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { gap: 12 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roundRoom: { width: 44, height: 44 },
  gap: { gap: 8 },
  card: { padding: 14, gap: 10 },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  photoTap: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 },
  photo: { width: 56, height: 56, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  photoEmpty: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: palette.line },
  photoSet: { backgroundColor: palette.fill },
  change: { minHeight: 28, justifyContent: 'flex-end', alignSelf: 'flex-start' },
  remove: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  underline: { textDecorationLine: 'underline' },
  field: { gap: 6 },
  input: { minHeight: 44, borderRadius: 12, borderWidth: 1.5, borderColor: palette.line, backgroundColor: palette.card, paddingHorizontal: 12, paddingVertical: 10 },
  tall: { minHeight: 62, textAlignVertical: 'top' },
  three: { flexDirection: 'row', gap: 10 },
  ing: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: radius.input, backgroundColor: palette.card, padding: 12 },
  qtyWrap: { width: 64 },
  qty: { textAlign: 'center', minHeight: 44, borderRadius: 12, borderWidth: 1.5, borderColor: palette.line },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  totals: { borderRadius: radius.card, backgroundColor: palette.card, padding: 16, gap: 4 },
  num: { fontVariant: ['lining-nums', 'tabular-nums'] },
});
