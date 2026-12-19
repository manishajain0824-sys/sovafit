import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';
import { calorieWarning, canEditCustomFood, customFoodFormFrom, customFoodPayload, emptyCustomFoodForm, foodErrorMessage, isUuid, naturalSugar, type CustomFoodForm } from '@caltracker/shared';
import { FoodSkeleton } from '@/components/food/food-ui';
import { painterCardStyle } from '@/components/ui/painter-style';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { Button, ErrorText, Screen, TextButton } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { cleanBarcode } from '@/lib/barcode-scan';
import { FoodCallError, fetchCustomFood, saveCustomFood } from '@/lib/food-items-api';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { useSession } from '@/lib/session';
import { inputFill, palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

type Field = { key: keyof CustomFoodForm; label: string; unit?: string; numeric?: boolean; placeholder?: string; hint?: string };

const BASICS: Field[] = [
  { key: 'name', label: 'Name', placeholder: 'e.g. Peanut crunch bar' },
  { key: 'brand', label: 'Brand (optional)' },
];
const ENERGY: Field[] = [
  { key: 'kcal', label: 'Calories', unit: 'kcal', numeric: true },
  { key: 'protein', label: 'Protein', unit: 'g', numeric: true },
];
// Sugars and fiber belong to carbs, saturated fat to fat, as on a label.
const CARBS: Field[] = [
  { key: 'carbs', label: 'Carbs', unit: 'g', numeric: true },
  { key: 'sugar', label: 'Total sugars', unit: 'g', numeric: true, hint: 'Optional. "Sugars" on the label.' },
  { key: 'addedSugar', label: 'Of which added sugars', unit: 'g', numeric: true, hint: 'Optional. "Includes added sugars" on the label.' },
  { key: 'fiber', label: 'Fiber', unit: 'g', numeric: true, hint: 'Optional.' },
];
const FAT: Field[] = [
  { key: 'fat', label: 'Fat', unit: 'g', numeric: true },
  { key: 'satFat', label: 'Of which saturated fat', unit: 'g', numeric: true, hint: 'Optional.' },
];
const SALT: Field[] = [{ key: 'sodium', label: 'Sodium', unit: 'mg', numeric: true, hint: 'Optional.' }];
const SERVING: Field[] = [
  { key: 'servingLabel', label: 'Serving name', placeholder: '1 bar' },
  { key: 'servingGrams', label: 'Grams in one serving', unit: 'g', numeric: true },
];

/**
 * Create a food: blocks in order (basics, energy and protein, carbohydrate, fat, salt, serving), numbers per 100 g. Needs a signal.
 * `?barcode=` (a scan that found nothing): the food is saved with the barcode, so the next scan in this workspace finds it.
 * `?edit=<food id>`: edit or delete my own food (the server refuses anyone else's).
 */
export default function CustomFoodScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ barcode?: string; edit?: string }>();
  const editId = isUuid(params.edit) ? params.edit : null;
  const { scheme } = useTheme();
  const { session, workspace } = useSession();
  const me = session?.user.id ?? null;
  const [form, setForm] = useState<CustomFoodForm>(emptyCustomFoodForm);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // The calorie note shows once a number field has been left or Save was pressed, not while typing (and is read out then).
  const [checked, setChecked] = useState(false);
  // Editing: the saved barcode (shown, kept on save); null until loaded. Creating: the scanned digits.
  const [savedBarcode, setSavedBarcode] = useState<string | null>(null);
  const [loading, setLoading] = useState(editId !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const saving = useRef(false);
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
      setProblems(r.errors);
      return;
    }
    saving.current = true;
    setBusy(true);
    setProblems([]);
    try {
      await saveCustomFood(r.food);
      router.back();
    } catch (e) {
      setProblems([foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.offline)]);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const block = (title: string, fields: Field[], note?: string, extra?: ReactNode) => (
    <View style={[painterCardStyle('l1', scheme), styles.block]} key={title}>
      <Text style={foodText.overline} accessibilityRole="header">
        {title}
      </Text>
      {note ? <Text style={[font(500, 13), foodText.muted]}>{note}</Text> : null}
      {fields.map((f) => (
        <View key={f.key} style={styles.field}>
          <Text style={font(700, 15)}>{f.label}</Text>
          {f.hint ? <Text style={[font(500, 13), foodText.muted]}>{f.hint}</Text> : null}
          <View style={styles.inputRow}>
            <FoodInput
              testID={`custom-${f.key}`}
              accessibilityLabel={f.label}
              value={form[f.key]}
              onChangeText={(v) => {
                setForm((p) => ({ ...p, [f.key]: v }));
                if (problems.length > 0) setProblems([]);
              }}
              onBlur={f.numeric ? () => setChecked(true) : undefined}
              placeholder={f.placeholder ?? (f.numeric ? '0' : undefined)}
              {...(f.numeric ? numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad) : {})}
              wrapStyle={styles.flex}
              style={[font(500, 17), styles.input]}
            />
            {f.unit ? <Text style={[font(700, 14), foodText.muted]}>{f.unit}</Text> : null}
          </View>
        </View>
      ))}
      {extra}
    </View>
  );

  const natural = naturalSugar(form);
  const calories = calorieWarning(form);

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
          {block('Food', BASICS)}
          {block('Energy and protein, per 100 g', ENERGY, 'Read it off the label, per 100 g.')}
          {block('Carbohydrate', CARBS, undefined, natural !== null ? <Text style={[font(500, 13), foodText.muted]} testID="custom-natural-sugar">Natural sugar: {natural} g</Text> : null)}
          {block('Fat', FAT)}
          {block('Salt', SALT)}
          {block('Serving (optional)', SERVING, 'Lets you log "2 bars" instead of grams.')}
        </>
      )}
      {checked && calories && problems.length === 0 ? (
        <Text style={[font(500, 14), foodText.muted]} accessibilityLiveRegion="polite" testID="custom-calorie-warning">
          {calories}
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
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14 },
});
