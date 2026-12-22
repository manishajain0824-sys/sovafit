import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { calorieWarning, canEditCustomFood, customFoodFormFrom, customFoodPayload, emptyCustomFoodForm, foodErrorMessage, isUuid, naturalSugar, type CustomFoodField, type CustomFoodForm, type LoggableFood } from '@caltracker/shared';
import { FoodSkeleton } from '@/components/food/food-ui';
import { painterCardStyle } from '@/components/ui/painter-style';
import { isMoreField, NutrientCards, PerAmountCard } from '@/components/food/custom-food-fields';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { Button, ErrorText, Screen, TextButton } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { cleanBarcode } from '@/lib/barcode-scan';
import { afterSaveTarget, errorsAfterChange, errorsFromSave, formNotes, routesWithoutFormUnderTop, type FieldErrors } from '@/lib/custom-food-form';
import { setCreatedNote, setPickedFood } from '@/lib/food-pick';
import { FoodCallError, fetchCustomFood, fetchCustomFoodByVersion, saveCustomFood } from '@/lib/food-items-api';
import { useSession } from '@/lib/session';
import { inputFill, palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

const BASICS: { key: 'name' | 'brand'; label: string; placeholder?: string }[] = [
  { key: 'name', label: 'Name', placeholder: 'e.g. Peanut crunch bar' },
  { key: 'brand', label: 'Brand' },
];

/**
 * Create a food: name and brand, "Values per [100] [g|ml]", calories / protein / carbs / fat in a 2-column grid, then
 * "More from the label". Numbers are typed per that amount and saved per 100 g; the amount becomes "1 serving (40 g)"
 * (customFoodPayload). Needs a signal.
 * `?barcode=` (a scan that found nothing): the food is saved with the barcode, so the next scan in this workspace finds it.
 * `?edit=<food id>`: edit or delete my own food (the server refuses anyone else's).
 */
export default function CustomFoodScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ barcode?: string; edit?: string; day?: string }>();
  const editId = isUuid(params.edit) ? params.edit : null;
  const { scheme } = useTheme();
  const { session, workspace } = useSession();
  const me = session?.user.id ?? null;
  const [form, setForm] = useState<CustomFoodForm>(emptyCustomFoodForm);
  const [problems, setProblems] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // The calorie note shows once a number field has been left or Save was pressed, not while typing (and is read out then).
  const [checked, setChecked] = useState(false);
  // Editing: the saved barcode (shown, kept on save); null until loaded. Creating: the scanned digits.
  const [savedBarcode, setSavedBarcode] = useState<string | null>(null);
  const [loading, setLoading] = useState(editId !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const saving = useRef(false);
  const removeFormTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The delayed stack clean-up after Save food must not run once this screen is gone.
  useEffect(() => () => { if (removeFormTimer.current) clearTimeout(removeFormTimer.current); }, []);
  const barcode = editId ? savedBarcode : cleanBarcode(params.barcode);

  useEffect(() => {
    if (!editId) return;
    let live = true;
    fetchCustomFood(editId).then(
      (f) => {
        if (!live) return;
        if (!f || !canEditCustomFood(f, me)) setLoadError("You can only edit foods you created.");
        else {
          setForm(customFoodFormFrom(f));
          setSavedBarcode(f.barcode ?? null);
        }
        setLoading(false);
      },
      (e: unknown) => {
        if (!live) return;
        setLoadError(foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.offline));
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
  }, [editId, me]);

  async function remove() {
    if (!workspace || !editId || saving.current) return;
    saving.current = true;
    setBusy(true);
    setProblems([]);
    try {
      await saveCustomFood({ workspace_id: workspace.workspaceId, id: editId, delete: true });
      router.back();
    } catch (e) {
      setProblems([foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.offline)]);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const confirmRemove = () =>
    Alert.alert('Delete this food?', 'It leaves My foods and the next scan of its barcode will not find it. Meals you already logged keep it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void remove() },
    ]);

  async function save() {
    if (!workspace || saving.current || loading || loadError) return;
    // An edit leaves the barcode out, so the saved one is kept.
    setChecked(true);
    const r = customFoodPayload(form, workspace.workspaceId, editId, editId ? null : barcode);
    if ('errors' in r) {
      const shown = errorsFromSave(r);
      setProblems(shown.problems);
      setFieldErrors(shown.fields);
      return;
    }
    saving.current = true;
    setBusy(true);
    setProblems([]);
    setFieldErrors({});
    try {
      const versionId = await saveCustomFood(r.food);
      // A new food opens its detail page (this form is removed from the stack, so Back lands on the add-food sheet); an edit goes back.
      let created: LoggableFood | null = null;
      if (!editId) created = await fetchCustomFoodByVersion(versionId).catch(() => null);
      const next = afterSaveTarget(!!editId, !!created, params.day);
      if (next.to === 'detail' && created) {
        setPickedFood(created);
        // A replace made the add sheet show for ~0.8 s between this form leaving and the detail page rising (look-check 789).
        // So push the detail page over this form (this form still covers the add sheet), then, once it has risen, take this form
        // out of the stack underneath it: Back from the detail still lands on the add sheet, as with a replace.
        router.push({ pathname: '/food/detail', params: next.params });
        removeFormTimer.current = setTimeout(() => {
          // If the person already came back to this form, there is nothing under it to remove; leave it.
          if (navigation.isFocused()) return;
          const state = navigation.getState();
          const routes = state ? routesWithoutFormUnderTop(state.routes, 'food/custom', 'food/detail') : null;
          // A plain reset action (the same shape as CommonActions.reset) with this form's route left out.
          if (state && routes) navigation.dispatch({ type: 'RESET', payload: { ...state, routes, index: routes.length - 1 } });
        }, 900);
      } else {
        // Went back instead (an edit, or the new food could not be read): a new food gets the "saved in Saved > Foods > Created" note.
        if (!editId) setCreatedNote(form.name.trim());
        router.back();
      }
    } catch (e) {
      setProblems([foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.offline)]);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  // Typing clears that field's message (a new amount or unit clears all) and the whole-food ones; Save checks again.
  const change = (key: CustomFoodField, v: string) => {
    // Typing under "More from the label" keeps it open, even if clearing the box would otherwise fold it shut.
    if (isMoreField(key)) setMoreOpen(true);
    setForm((p) => ({ ...p, [key]: v }));
    setFieldErrors((e) => errorsAfterChange(e, key));
    if (problems.length > 0) setProblems([]);
  };

  const basics = (
    <View style={[painterCardStyle('l1', scheme), styles.block]}>
      {BASICS.map((f) => (
        <View key={f.key} style={styles.field}>
          <Text style={font(700, 15)}>{f.label}</Text>
          <FoodInput
            testID={`custom-${f.key}`}
            accessibilityLabel={f.label}
            value={form[f.key]}
            onChangeText={(v) => change(f.key, v)}
            placeholder={f.placeholder}
            wrapStyle={styles.flex}
            style={[font(500, 17), styles.input, fieldErrors[f.key] ? styles.inputError : null]}
          />
          {fieldErrors[f.key] ? (
            <ErrorText testID={`custom-${f.key}-error`} code="custom_food_invalid">
              {fieldErrors[f.key]}
            </ErrorText>
          ) : null}
        </View>
      ))}
    </View>
  );

  const natural = naturalSugar(form);
  const calories = calorieWarning(form);
  const { summary, calorieNote } = formNotes({ fields: fieldErrors, problems, calories, checked });

  return (
    <Screen
      inSheet
      header={
        <View style={styles.header}>
          <Text style={[foodText.title, styles.flex]} accessibilityRole="header">
            {editId ? 'Edit food' : 'Create a food'}
          </Text>
          <CloseButton testID="custom-close" onPress={() => router.back()} />
        </View>
      }
      footer={<Button title={busy ? 'Saving…' : 'Save food'} onPress={() => void save()} disabled={busy || loading || !!loadError} testID="custom-save" />}
    >
      {loading ? <FoodSkeleton rows={5} /> : null}
      {loadError ? (
        <ErrorText testID="custom-load-error" code="food_open_failed">
          {loadError}
        </ErrorText>
      ) : null}
      {barcode ? (
        <View style={[painterCardStyle('l1', scheme), styles.block]} testID="custom-barcode">
          <Text style={foodText.overline}>Barcode</Text>
          <Text style={font(700, 17)} accessibilityLabel={`Barcode ${barcode.split('').join(' ')}`}>
            {barcode}
          </Text>
        </View>
      ) : null}
      {loading || loadError ? null : (
        <>
          {basics}
          <PerAmountCard form={form} errors={fieldErrors} onChange={change} onUnit={(u) => change('perUnit', u)} scheme={scheme} />
          <NutrientCards form={form} errors={fieldErrors} onChange={change} onBlur={() => setChecked(true)} natural={natural} scheme={scheme} moreOpen={moreOpen} onToggleMore={() => setMoreOpen((o) => !o)} />
        </>
      )}
      {summary ? (
        <ErrorText testID="custom-field-summary" code="custom_food_invalid">
          {summary}
        </ErrorText>
      ) : null}
      {calorieNote ? (
        <Text style={[font(500, 14), foodText.muted]} accessibilityLiveRegion="polite" testID="custom-calorie-warning">
          {calorieNote}
        </Text>
      ) : null}
      {problems.map((p) => (
        <ErrorText key={p} testID="custom-problem" code="custom_food_invalid">
          {p}
        </ErrorText>
      ))}
      {editId && !loading && !loadError ? <TextButton title="Delete food" destructive testID="custom-delete" onPress={confirmRemove} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  block: { gap: 10 },
  field: { gap: 6 },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14 },
  inputError: { borderColor: palette.danger },
});
