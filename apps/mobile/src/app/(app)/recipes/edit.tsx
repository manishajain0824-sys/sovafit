import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  MAX_RECIPE_CATEGORIES,
  RECIPE_LIMITS,
  amountText,
  emptyRecipeForm,
  foodErrorMessage,
  ingredientGrams,
  parseAmount,
  recipeDraftTotals,
  recipeFormProblems,
  recipeMetaLine,
  scaleNutrients,
  servingDisplay,
  toggleRecipeCategory,
  type RecipeForm,
  type RecipeFormIngredient,
  type RecipePhoto,
} from '@caltracker/shared';
import { CategoryToggles } from '@/components/food/category-chips';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { CloseIcon } from '@/components/food/icons';
import { Button, ErrorText, Screen, TextButton, TextField } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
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
 * Build or change my own recipe: photo (shrunk on the phone to fit the 200 KB limit), name, servings it makes,
 * ingredients (each picked on Add food, then its amount), how to make it, and the per-serving numbers as they change.
 * Saving makes a new version; meals already logged keep their numbers.
 */
export default function RecipeEditScreen() {
  const router = useRouter();
  const { lift } = useTheme();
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
    const problems = recipeFormProblems(form);
    if (problems[0]) {
      setError(problems[0]);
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
  return (
    <Screen
      footer={<Button title={busy ? 'Saving…' : 'Save recipe'} onPress={() => void save()} disabled={busy || !loaded} testID="recipe-save" />}
    >
      <View style={styles.top}>
        <BackButton testID="recipe-edit-back" accessibilityLabel="Back" fallback="/recipes" />
        <Text style={foodText.title} accessibilityRole="header">
          {params.id ? 'Edit recipe' : 'New recipe'}
        </Text>
      </View>

      {error ? (
        <ErrorText testID="recipe-edit-error" code="recipe_save_failed">
          {error}
        </ErrorText>
      ) : null}

      <View style={styles.gap}>
        <Pressable
          onPress={() => void pickPhoto()}
          accessibilityRole="button"
          accessibilityLabel={hasPhoto ? 'Change photo' : 'Add photo'}
          testID="recipe-photo"
          style={({ pressed }) => [styles.photo, pressed && { opacity: pressedOpacity }]}
        >
          {shownPhoto ? <Image source={{ uri: shownPhoto }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Text style={font(700, 15)}>{hasPhoto ? 'Photo set' : 'Add photo'}</Text>}
        </Pressable>
        <Text style={[font(500, 13), foodText.muted]}>Compressed for you</Text>
        {hasPhoto ? <TextButton title="Remove photo" align="start" testID="recipe-photo-remove" onPress={() => (setPicked(null), setRemovePhoto(true))} /> : null}
      </View>

      <TextField label="Name" value={form.name} onChangeText={(name) => patch({ name })} maxLength={RECIPE_LIMITS.nameMax} testID="recipe-name-input" autoCapitalize="sentences" />
      <TextField
        label="Servings it makes"
        value={form.yieldServings}
        onChangeText={(yieldServings) => patch({ yieldServings })}
        testID="recipe-yield-input"
        {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
      />
      <View style={styles.times}>
        <View style={styles.flex}>
          <TextField label="Prep time (optional)" value={form.prepMinutes} onChangeText={(prepMinutes) => patch({ prepMinutes })} placeholder="min" testID="recipe-prep-input" {...numericInputProps('whole', Platform.OS === 'ios' && Platform.isPad)} />
        </View>
        <View style={styles.flex}>
          <TextField label="Cook time (optional)" value={form.cookMinutes} onChangeText={(cookMinutes) => patch({ cookMinutes })} placeholder="min" testID="recipe-cook-input" {...numericInputProps('whole', Platform.OS === 'ios' && Platform.isPad)} />
        </View>
      </View>
      <View style={styles.gap}>
        <Text style={foodText.overline} accessibilityRole="header">
          Category
        </Text>
        <CategoryToggles
          selected={form.categories}
          onToggle={(c) => patch({ categories: toggleRecipeCategory(form.categories, c) })}
          max={MAX_RECIPE_CATEGORIES}
          label="Categories"
          testIDPrefix="recipe-category"
        />
      </View>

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
                testID={`recipe-ingredient-qty-${i}`}
                accessibilityLabel={`Amount of ${ing.snapshot.name}`}
                defaultValue={amountText(ing.quantity)}
                onChangeText={(t) => setQuantity(i, t)}
                {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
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

      <TextField label="How to make it" value={form.howTo} onChangeText={(howTo) => patch({ howTo })} multiline maxLength={RECIPE_LIMITS.howToMax} testID="recipe-howto-input" autoCapitalize="sentences" />

      {totals ? (
        <View style={[styles.card, lift()]} testID="recipe-edit-totals">
          <Text style={foodText.overline}>Per serving</Text>
          <Text style={[font(800, 28), styles.num]}>{Math.round(totals.perServing.kcal)} kcal</Text>
          <Text style={[font(500, 13), foodText.muted]}>{recipeMetaLine(totals.perServing)}</Text>
        </View>
      ) : null}

      {params.id ? <TextButton title="Remove recipe" destructive testID="recipe-remove" onPress={remove} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  gap: { gap: 8 },
  times: { flexDirection: 'row', gap: 12 },
  photo: { height: 140, borderRadius: radius.card, overflow: 'hidden', backgroundColor: palette.fill, alignItems: 'center', justifyContent: 'center' },
  ing: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: radius.input, backgroundColor: palette.card, padding: 12 },
  qtyWrap: { width: 64 },
  qty: { textAlign: 'center', minHeight: 44, borderRadius: 12, borderWidth: 1.5, borderColor: palette.line },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: radius.card, backgroundColor: palette.card, padding: 16, gap: 4 },
  num: { fontVariant: ['lining-nums', 'tabular-nums'] },
});
