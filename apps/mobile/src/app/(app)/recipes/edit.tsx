import { cardLevels } from '@caltracker/design-tokens';
import { randomUUID } from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@/lib/use-focus-effect';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Image, Keyboard, Pressable, StyleSheet, Text, View, type TextInputProps } from 'react-native';
import {
  RECIPE_LIMITS,
  emptyRecipeForm,
  firstRecipeProblem,
  foodErrorMessage,
  recipeDraftTotals,
  type RecipeForm,
  type RecipeFormIngredient,
  type RecipePhoto,
  type RecipeStep,
} from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { CameraIcon, MoreIcon } from '@/components/food/icons';
import { InstructionsCard } from '@/components/food/recipe-instructions';
import { RecipeIngredients, RecipeNutritionCard } from '@/components/food/recipe-ingredients';
import { CategoryRows, PickerBox, RecipePickerSheet, type RecipePicker } from '@/components/food/recipe-pickers';
import { RecipeEditorTitle, RecipePages, RecipeStepButtons, RecipeStepper, useRecipePager } from '@/components/food/recipe-steps';
import { Card, ErrorText, Screen } from '@/components/ui';
import { MenuSheet } from '@/components/ui/menu-sheet';
import { BackButton } from '@/components/ui/nav-buttons';
import type { ScreenScroll } from '@/components/ui/screen';
import { PhotoError, compressRecipePhoto, type CompressedRecipePhoto } from '@/lib/compress-photo';
import { FoodCallError } from '@/lib/food-items-api';
import { setPendingIngredient, takePendingIngredient, withIngredient } from '@/lib/recipe-draft';
import { recipeChanged } from '@/lib/recipe-changed';
import { keyedLines, moveLine, type EditorLine } from '@/lib/recipe-ingredients';
import { minutesText } from '@/lib/recipe-pickers';
import { removeRecipeWords } from '@/lib/community-recipes-api';
import { useCommunityRecipes } from '@/lib/use-new-stickers';
import { deleteMyRecipe, fetchIngredientFoods, fetchRecipeIngredients, recipePhotoUrls, saveMyRecipe, uploadRecipePhoto } from '@/lib/recipes-api';
import { formFromRecipe } from '@/lib/recipes-logic';
import { useDiscardGuard } from '@/lib/use-discard-guard';
import { useRecipes } from '@/lib/use-recipes';
import { useSession } from '@/lib/session';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** The form while it is edited: each ingredient line has a key of its own. */
type EditorForm = Omit<RecipeForm, 'ingredients'> & { ingredients: EditorLine[] };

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
  const sharingOn = useCommunityRecipes();
  const asking = useRef(false);
  const workspaceId = workspace?.workspaceId ?? null;
  const params = useLocalSearchParams<{ id?: string }>();
  const { recipes } = useRecipes();
  const existing = params.id ? (recipes.find((r) => r.id === params.id && r.ownerRole === 'client') ?? null) : null;
  const [recipeId] = useState(() => params.id ?? randomUUID());

  const [form, setForm] = useState<EditorForm>(() => ({ ...emptyRecipeForm(), ingredients: [] }));
  /** The form as it was opened: leaving asks first once it differs. */
  const [start, setStart] = useState(form);
  const [loaded, setLoaded] = useState(!params.id);
  const [stored, setStored] = useState<RecipePhoto | null>(null);
  const [storedUrl, setStoredUrl] = useState<string | null>(null);
  const [picked, setPicked] = useState<CompressedRecipePhoto | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const guard = useDiscardGuard(loaded && (recipeChanged(start, form) || picked !== null || (removePhoto && stored !== null)), busy);
  const [menuOpen, setMenuOpen] = useState(false);
  const [picker, setPicker] = useState<RecipePicker | null>(null);
  const open = (p: RecipePicker) => {
    Keyboard.dismiss();
    setPicker(p);
  };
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
        const opened = { ...formFromRecipe(existing, ingredients), ingredients: keyedLines(ingredients, randomUUID) };
        setForm(opened);
        setStart(opened);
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
      if (next) setForm((f) => ({ ...f, ingredients: keyedLines(withIngredient(f.ingredients, next), randomUUID) }));
    }, []),
  );
  useEffect(() => () => setPendingIngredient(null), []);

  const patch = (p: Partial<EditorForm>) => setForm((f) => ({ ...f, ...p }));
  const setLines = (change: (lines: EditorLine[]) => EditorLine[]) => setForm((f) => ({ ...f, ingredients: change(f.ingredients) }));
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
    Keyboard.dismiss();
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
      guard.leave(() => router.back());
    } catch (e) {
      if (e instanceof PhotoError) setError(e.message);
      else if (e instanceof FoodCallError) setError(e.code === '54000' ? 'You have reached the most recipes you can keep. Remove one to add another.' : foodErrorMessage(e.code, e.noSignal));
      else setError("Couldn't save the recipe. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!workspaceId || !me || asking.current) return;
    asking.current = true;
    const words = await removeRecipeWords(sharingOn, me, recipeId);
    asking.current = false;
    Alert.alert('Remove this recipe?', words, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          setBusy(true);
          deleteMyRecipe(workspaceId, recipeId).then(
            () => guard.leave(() => router.dismissTo('/recipes')),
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
              <PickerBox value={form.yieldServings} spoken="Servings it makes" onPress={() => open({ kind: 'servings' })} testID="recipe-yield" />
            </Field>
          </View>
          <View style={styles.flex}>
            <Field label="Prep">
              <PickerBox value={minutesText(form.prepMinutes)} spoken="Prep time" onPress={() => open({ kind: 'prep' })} testID="recipe-prep" />
            </Field>
          </View>
          <View style={styles.flex}>
            <Field label="Cook">
              <PickerBox value={minutesText(form.cookMinutes)} spoken="Cook time" onPress={() => open({ kind: 'cook' })} testID="recipe-cook" />
            </Field>
          </View>
        </View>
      </Card>
      <CategoryRows picked={form.categories} onOpen={(group) => open({ kind: 'category', group })} />
    </>
  );
  const ingredients = (
    <>
      <RecipeIngredients
        lines={form.ingredients}
        held={held}
        typing={typing}
        onQuantity={(key, quantity) => setLines((l) => l.map((i) => (i.key === key ? { ...i, quantity } : i)))}
        onUnit={(key) => open({ kind: 'unit', key })}
        onRemove={(key) => setLines((l) => l.filter((i) => i.key !== key))}
        onMove={(from, to) => setLines((l) => moveLine(l, from, to))}
        onAdd={() => !busy && router.push({ pathname: '/food/search', params: { pick: 'recipe' } })}
      />
      {totals ? <RecipeNutritionCard totals={totals} /> : null}
    </>
  );
  const instructions = (
    <>
      {/* A recipe that has just opened starts a new history, so Undo never empties it. */}
      <InstructionsCard key={loaded ? 'open' : 'loading'} typing={typing} start={{ text: form.howTo, marks: form.howToMarks ?? [] }} onChange={({ text, marks }) => patch({ howTo: text, howToMarks: marks })} />
      <Field label="Notes" optional size={15}>
        <FoodInput
          {...typing}
          testID="recipe-notes-input"
          accessibilityLabel="Notes, optional"
          value={form.notes ?? ''}
          onChangeText={(notes) => patch({ notes })}
          placeholder="e.g., meal prep, storage, substitutions…"
          maxLength={RECIPE_LIMITS.notesMax}
          autoCapitalize="sentences"
          multiline
          style={[font(500, 15), styles.input, styles.tall]}
        />
      </Field>
    </>
  );

  const move = (step: RecipeStep) => {
    setError(null);
    goTo(step);
  };
  return (
    <>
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
                  <Pressable onPress={() => setMenuOpen(true)} disabled={busy} accessibilityRole="button" accessibilityLabel="More" testID="recipe-more" style={({ pressed }) => [styles.round, lift('outline'), pressed && { opacity: pressedOpacity }]}>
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
            items={[{ label: 'Remove recipe', icon: 'bin', testID: 'recipe-remove', destructive: true, onPress: () => void remove() }]}
            onClose={() => setMenuOpen(false)}
          />
          {error ? (
            <ErrorText testID="recipe-edit-error" code="recipe_save_failed">
              {error}
            </ErrorText>
          ) : null}
          {/* While it saves, nothing here takes a tap: a change made now would not be in the saved recipe. */}
          <View pointerEvents={busy ? 'none' : 'auto'}>
            <RecipePages pager={pager} pages={[details, ingredients, instructions]} />
          </View>
        </Screen>
      </View>
      {/* Outside the pages, so a finger moving on a sheet never swipes them. */}
      <RecipePickerSheet
        picker={picker}
        fields={form}
        lines={form.ingredients}
        onChange={patch}
        onUnit={(key, servingLabel) => setLines((l) => l.map((i) => (i.key === key ? { ...i, servingLabel } : i)))}
        onClose={() => setPicker(null)}
      />
    </>
  );
}

/** A label over its box, as drawn ("Description (optional)"). */
function Field({ label, optional = false, size = 13, children }: { label: string; optional?: boolean; size?: number; children: ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={font(800, size)}>
        {label}
        {optional ? <Text style={[font(500, size), foodText.muted]}> (optional)</Text> : null}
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
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
});
