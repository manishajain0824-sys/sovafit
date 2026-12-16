import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { customFoodPayload, emptyCustomFoodForm, foodErrorMessage, type CustomFoodForm } from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { Button, ErrorText, Screen } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { cleanBarcode } from '@/lib/barcode-scan';
import { FoodCallError, saveCustomFood } from '@/lib/food-items-api';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { useSession } from '@/lib/session';
import { inputFill, palette, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

type Field = { key: keyof CustomFoodForm; label: string; unit?: string; numeric?: boolean; placeholder?: string };

const BASICS: Field[] = [
  { key: 'name', label: 'Name', placeholder: 'e.g. Peanut crunch bar' },
  { key: 'brand', label: 'Brand (optional)' },
];
const PER_100: Field[] = [
  { key: 'kcal', label: 'Calories', unit: 'kcal', numeric: true },
  { key: 'protein', label: 'Protein', unit: 'g', numeric: true },
  { key: 'carbs', label: 'Carbs', unit: 'g', numeric: true },
  { key: 'fat', label: 'Fat', unit: 'g', numeric: true },
];
const MORE: Field[] = [
  { key: 'fiber', label: 'Fiber', unit: 'g', numeric: true },
  { key: 'sugar', label: 'Sugar', unit: 'g', numeric: true },
  { key: 'satFat', label: 'Saturated fat', unit: 'g', numeric: true },
  { key: 'sodium', label: 'Sodium', unit: 'mg', numeric: true },
];
const SERVING: Field[] = [
  { key: 'servingLabel', label: 'Serving name', placeholder: '1 bar' },
  { key: 'servingGrams', label: 'Grams in one serving', unit: 'g', numeric: true },
];

/** Create a food: blocks in order (basics, numbers per 100 g, more nutrition, serving). Needs a signal. */
export default function CustomFoodScreen() {
  const router = useRouter();
  // Set when opened from a scan that found nothing: the digits are shown so the person knows which pack this is for.
  const barcode = cleanBarcode(useLocalSearchParams<{ barcode?: string }>().barcode);
  const { lift } = useTheme();
  const { workspace } = useSession();
  const [form, setForm] = useState<CustomFoodForm>(emptyCustomFoodForm);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  async function save() {
    if (!workspace || saving.current) return;
    const r = customFoodPayload(form, workspace.workspaceId);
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

  const block = (title: string, fields: Field[], note?: string) => (
    <View style={[styles.block, lift()]} key={title}>
      <Text style={foodText.overline} accessibilityRole="header">
        {title}
      </Text>
      {note ? <Text style={[font(500, 13), foodText.muted]}>{note}</Text> : null}
      {fields.map((f) => (
        <View key={f.key} style={styles.field}>
          <Text style={font(700, 15)}>{f.label}</Text>
          <View style={styles.inputRow}>
            <FoodInput
              testID={`custom-${f.key}`}
              accessibilityLabel={f.label}
              value={form[f.key]}
              onChangeText={(v) => {
                setForm((p) => ({ ...p, [f.key]: v }));
                if (problems.length > 0) setProblems([]);
              }}
              placeholder={f.placeholder ?? (f.numeric ? '0' : undefined)}
              {...(f.numeric ? numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad) : {})}
              wrapStyle={styles.flex}
              style={[font(500, 17), styles.input]}
            />
            {f.unit ? <Text style={[font(700, 14), foodText.muted]}>{f.unit}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );

  return (
    <Screen
      inSheet
      header={
        <View style={styles.header}>
          <Text style={[font(800, 24), styles.flex]} accessibilityRole="header">
            Create a food
          </Text>
          <CloseButton testID="custom-close" onPress={() => router.back()} />
        </View>
      }
      footer={<Button title={busy ? 'Saving…' : 'Save food'} onPress={() => void save()} disabled={busy} testID="custom-save" />}
    >
      {barcode ? (
        <View style={[styles.block, lift()]} testID="custom-barcode">
          <Text style={foodText.overline}>Barcode</Text>
          <Text style={font(700, 17)} accessibilityLabel={`Barcode ${barcode.split('').join(' ')}`}>
            {barcode}
          </Text>
        </View>
      ) : null}
      {block('Food', BASICS)}
      {block('Nutrition per 100 g', PER_100, 'Read it off the label, per 100 g.')}
      {block('More nutrition (optional)', MORE)}
      {block('Serving (optional)', SERVING, 'Lets you log "2 bars" instead of grams.')}
      {problems.map((p) => (
        <ErrorText key={p} testID="custom-problem" code="custom_food_invalid">
          {p}
        </ErrorText>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  block: { borderRadius: radius.card, backgroundColor: palette.card, padding: 16, gap: 10 },
  field: { gap: 6 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14 },
});
