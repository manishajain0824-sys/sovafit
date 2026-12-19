import { Platform, StyleSheet, Text, View } from 'react-native';
import type { ThemeName } from '@caltracker/design-tokens';
import type { CustomFoodField, CustomFoodForm, PerUnit } from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { ErrorText, Segment } from '@/components/ui';
import { painterCardStyle } from '@/components/ui/painter-style';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { inputFill, palette } from '@/theme/theme';

export type NumberField = { key: CustomFoodField; label: string; unit: string };
type FieldErrors = Partial<Record<CustomFoodField, string>>;

/** The four every label has, in an even 2-column grid. */
export const MAIN_NUMBERS: readonly NumberField[] = [
  { key: 'kcal', label: 'Calories', unit: 'kcal' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbs', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
];
/** Everything else, under "More from the label" (sugars and fiber belong to carbs, saturated fat to fat). */
export const MORE_NUMBERS: readonly NumberField[] = [
  { key: 'sugar', label: 'Total sugars', unit: 'g' },
  { key: 'addedSugar', label: 'Added sugars', unit: 'g' },
  { key: 'fiber', label: 'Fiber', unit: 'g' },
  { key: 'satFat', label: 'Saturated fat', unit: 'g' },
  { key: 'sodium', label: 'Sodium', unit: 'mg' },
];
const UNITS: ReadonlyArray<{ value: PerUnit; label: string }> = [
  { value: 'g', label: 'g' },
  { value: 'ml', label: 'ml' },
];

/** "2 fields need attention above." beside Save, so a message under a field scrolled out of view is not missed. */
export const fieldSummary = (n: number): string | null => (n === 0 ? null : n === 1 ? '1 field needs attention above.' : `${n} fields need attention above.`);

/** After a label scan: the boxes it could not read ("Couldn't read this. Type it or leave it."). */
type Missed = ReadonlySet<CustomFoodField>;
type Common = { form: CustomFoodForm; errors: FieldErrors; onChange: (key: CustomFoodField, value: string) => void; onBlur: () => void; missed?: Missed };
export const MISSED_NOTE = "Couldn't read this. Type it or leave it.";

/** The note under a box a label scan left empty; a field's own message takes its place. */
function MissedNote({ field }: { field: CustomFoodField }) {
  return (
    <Text style={[font(700, 13), styles.missed]} testID={`custom-${field}-missed`}>
      {MISSED_NOTE}
    </Text>
  );
}
const decimalKeys = () => numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad);

/** One number: label, an empty box (no "0" placeholder), its unit, and a short message under it when it needs one. */
function NumberInput({ field, form, errors, onChange, onBlur, missed }: Common & { field: NumberField }) {
  const error = errors[field.key];
  const unread = !error && missed?.has(field.key) === true;
  return (
    <View style={styles.field}>
      <Text style={font(700, 15)}>{field.label}</Text>
      <View style={styles.inputRow}>
        <FoodInput
          testID={`custom-${field.key}`}
          accessibilityLabel={`${field.label} in ${field.unit} per ${form.per.trim() || '100'} ${form.perUnit}`}
          value={form[field.key]}
          onChangeText={(v) => onChange(field.key, v)}
          onBlur={onBlur}
          {...decimalKeys()}
          wrapStyle={styles.flex}
          style={[font(500, 17), styles.input, error ? styles.inputError : unread ? styles.inputMissed : null]}
        />
        <Text style={[font(700, 14), foodText.muted]}>{field.unit}</Text>
      </View>
      {error ? (
        <ErrorText testID={`custom-${field.key}-error`} code="custom_food_invalid">
          {error}
        </ErrorText>
      ) : unread ? (
        <MissedNote field={field.key} />
      ) : null}
    </View>
  );
}

/** "Values per [100] [g|ml]": the amount the label's column is for. It also becomes 1 serving when logging. */
export function PerAmountCard({ form, errors, onChange, onUnit, scheme, missed, readFrom }: Omit<Common, 'onBlur'> & { onUnit: (u: PerUnit) => void; scheme: ThemeName; readFrom?: string | null }) {
  const error = errors.per;
  const unread = !error && missed?.has('per') === true;
  return (
    <View style={[painterCardStyle('l1', scheme), styles.block]} testID="custom-per-card">
      <View style={styles.perRow}>
        <Text style={font(800, 17)}>Values per</Text>
        <FoodInput
          testID="custom-per"
          accessibilityLabel={`Values per amount, in ${form.perUnit === 'ml' ? 'millilitres' : 'grams'}`}
          value={form.per}
          onChangeText={(v) => onChange('per', v)}
          {...decimalKeys()}
          wrapStyle={styles.perInputWrap}
          style={[font(800, 22), styles.input, styles.perInput, error ? styles.inputError : unread ? styles.inputMissed : null]}
        />
        <View style={styles.unitWrap}>
          <Segment testID="custom-per-unit" options={UNITS} value={form.perUnit} onChange={onUnit} />
        </View>
      </View>
      <Text style={[font(500, 13), foodText.muted]} testID="custom-per-note">
        {readFrom
          ? `Read from the label: “${readFrom}”. Becomes 1 serving when you log it.`
          : 'The amount the label’s column is for. This also becomes 1 serving when you log it.'}
      </Text>
      {error ? (
        <ErrorText testID="custom-per-error" code="custom_food_invalid">
          {error}
        </ErrorText>
      ) : unread ? (
        <MissedNote field="per" />
      ) : null}
    </View>
  );
}

/** Calories, protein, carbs and fat in an even 2-column grid, then "More from the label". `natural`: the natural-sugar note. */
export function NutrientCards({ natural, scheme, ...common }: Common & { natural: number | null; scheme: ThemeName }) {
  const rows = [MAIN_NUMBERS.slice(0, 2), MAIN_NUMBERS.slice(2, 4)];
  return (
    <>
      <View style={[painterCardStyle('l1', scheme), styles.block]} testID="custom-main">
        {rows.map((row) => (
          <View key={row[0]?.key} style={styles.gridRow}>
            {row.map((f) => (
              <View key={f.key} style={styles.flex}>
                <NumberInput field={f} {...common} />
              </View>
            ))}
          </View>
        ))}
      </View>
      <View style={[painterCardStyle('l1', scheme), styles.block]} testID="custom-more">
        <Text style={foodText.overline} accessibilityRole="header">
          More from the label
        </Text>
        {MORE_NUMBERS.map((f) => (
          <NumberInput key={f.key} field={f} {...common} />
        ))}
        {natural !== null ? (
          <Text style={[font(500, 13), foodText.muted]} testID="custom-natural-sugar">
            Natural sugar: {natural} g
          </Text>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { gap: 10 },
  field: { gap: 6 },
  gridRow: { flexDirection: 'row', gap: 12 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  perRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  perInputWrap: { width: 96 },
  perInput: { minHeight: 56, textAlign: 'center' },
  unitWrap: { width: 112 },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14 },
  inputError: { borderColor: palette.danger },
  inputMissed: { borderColor: palette.warning, borderWidth: 2 },
  missed: { color: palette.warning },
});
