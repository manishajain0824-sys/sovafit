import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ThemeName } from '@caltracker/design-tokens';
import { numbersFor, numbersHeading, pieceCheckLine, pieceWord, type CustomFoodField, type CustomFoodForm, type FoodMode, type PerUnit, type PieceChoice } from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { FoodChip } from '@/components/food/food-ui';
import { CheckTag, PreparedNotice } from '@/components/food/label-ui';
import { Card, Divider, ErrorText, Segment } from '@/components/ui';
import { painterCardStyle } from '@/components/ui/painter-style';
import type { LabelMarks } from '@/lib/label-flow';
import { isLargeText, perBoxWidth } from '@/lib/large-text';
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
const MODES: ReadonlyArray<{ value: FoodMode; label: string }> = [
  { value: 'amount', label: 'An amount' },
  { value: 'piece', label: '1 piece' },
];
const PIECES: ReadonlyArray<{ value: PieceChoice; label: string }> = [
  { value: 'piece', label: 'piece' },
  { value: 'bar', label: 'bar' },
  { value: 'slice', label: 'slice' },
  { value: 'own', label: 'Your own word' },
];

/** Whether a field lives under "More from the label" (typing in one pins that section open). */
export const isMoreField = (key: CustomFoodField) => MORE_NUMBERS.some((f) => f.key === key);

/**
 * `marks`: only on a form filled from a label photo. What the photo's reading was not sure of (see label-flow.ts).
 * `fontScale`: the phone's text size (the screen passes it; these parts use no hooks). At large text the 2-column grid
 * becomes one column and the "Values per" box and its g / ml switch get the room their text needs.
 */
type Common = { form: CustomFoodForm; errors: FieldErrors; onChange: (key: CustomFoodField, value: string) => void; onBlur: () => void; marks?: LabelMarks; fontScale?: number };
/** A marked box that is still empty gets the amber edge: the person has a number to type there. A filled one only has the tag. */
const needsNumber = (marks: LabelMarks | undefined, key: CustomFoodField, value: string) => !!marks?.check.includes(key) && value === '';
const decimalKeys = () => numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad);

/** One number: label, an empty box (no "0" placeholder), its unit, and a short message under it when it needs one. */
function NumberInput({ field, form, errors, onChange, onBlur, marks }: Common & { field: NumberField }) {
  const error = errors[field.key];
  const marked = !!marks?.check.includes(field.key);
  const from = field.key === 'kcal' ? (marks?.kcalFrom ?? null) : null;
  return (
    <View style={styles.field}>
      {marked ? (
        <View style={styles.labelRow}>
          <Text style={font(700, 15)}>{field.label}</Text>
          <CheckTag testID={`custom-${field.key}-check`} />
        </View>
      ) : (
        <Text style={font(700, 15)}>{field.label}</Text>
      )}
      <View style={styles.inputRow}>
        <FoodInput
          testID={`custom-${field.key}`}
          accessibilityLabel={`${field.label} in ${field.unit} per ${numbersFor(form)}${marked ? ', check this against the pack' : ''}`}
          value={form[field.key]}
          onChangeText={(v) => onChange(field.key, v)}
          onBlur={onBlur}
          {...decimalKeys()}
          wrapStyle={styles.flex}
          style={[font(500, 17), styles.input, needsNumber(marks, field.key, form[field.key]) ? styles.inputCheck : null, error ? styles.inputError : null]}
        />
        <Text style={[font(700, 14), foodText.muted]}>{field.unit}</Text>
      </View>
      {from ? (
        <Text style={[font(500, 13), foodText.muted]} testID="custom-kcal-from">
          {from}
        </Text>
      ) : null}
      {error ? (
        <ErrorText testID={`custom-${field.key}-error`} code="custom_food_invalid">
          {error}
        </ErrorText>
      ) : null}
    </View>
  );
}

type PerCardProps = Omit<Common, 'onBlur'> & { onUnit: (u: PerUnit) => void; onMode: (m: FoodMode) => void; onPiece: (p: PieceChoice) => void; scheme: ThemeName };
const PER_HINT = "The amount the label's column is for. This also becomes 1 serving when you log it.";
const PER_NOT_READ = "We couldn't read this. Look for the amount or serving size on the pack.";

/** What the numbers are for. "An amount": "Values per [100] [g|ml]". "1 piece": what one is called and its weight. Either becomes 1 serving when logging. */
export function PerAmountCard({ form, errors, onChange, onUnit, onMode, onPiece, scheme, fontScale }: PerCardProps) {
  return (
    <View style={[painterCardStyle('l1', scheme), styles.block]} testID="custom-per-card">
      <Segment testID="custom-mode" options={MODES} value={form.mode} onChange={onMode} />
      {form.mode === 'piece' ? pieceFields({ form, errors, onChange, onPiece }) : amountFields({ form, errors, onChange, onUnit, fontScale })}
    </View>
  );
}

function amountFields({ form, errors, onChange, onUnit, marks, scheme, fontScale = 1 }: Pick<PerCardProps, 'form' | 'errors' | 'onChange' | 'onUnit' | 'marks' | 'fontScale'> & { scheme?: ThemeName }) {
  const error = errors.per;
  const large = isLargeText(fontScale);
  const marked = !!marks?.check.includes('per');
  const notRead = needsNumber(marks, 'per', form.per);
  // From a photo: the amount that was not read says so; a label for the prepared food says that in place of the usual line.
  const hint = marked ? (
    <Text style={[font(500, 13), foodText.muted]} testID="custom-per-check">
      <View style={styles.inlineTag}>
        <CheckTag />
      </View>
      {notRead ? PER_NOT_READ : PER_HINT}
    </Text>
  ) : marks?.prepared ? null : (
    <Text style={[font(500, 13), foodText.muted]}>{PER_HINT}</Text>
  );
  return (
    <>
      <View style={styles.perRow}>
        <Text style={font(800, 17)}>Values per</Text>
        <FoodInput
          testID="custom-per"
          accessibilityLabel={`Values per amount, in ${form.perUnit === 'ml' ? 'millilitres' : 'grams'}`}
          value={form.per}
          onChangeText={(v) => onChange('per', v)}
          {...decimalKeys()}
          wrapStyle={{ width: perBoxWidth(fontScale) }}
          style={[font(800, 22), styles.input, styles.perInput, notRead ? styles.inputCheck : null, error ? styles.inputError : null]}
        />
        {/* At large text a fixed 112 cut "ml" off: the switch takes the width of its own words there. */}
        <View style={large ? styles.unitWrapLarge : styles.unitWrap}>
          <Segment testID="custom-per-unit" options={UNITS} value={form.perUnit} onChange={onUnit} hug={large} />
        </View>
      </View>
      {hint}
      {marks?.prepared && scheme ? <PreparedNotice scheme={scheme} /> : null}
      {error ? (
        <ErrorText testID="custom-per-error" code="custom_food_invalid">
          {error}
        </ErrorText>
      ) : null}
    </>
  );
}

function pieceFields({ form, errors, onChange, onPiece }: Pick<PerCardProps, 'form' | 'errors' | 'onChange' | 'onPiece'>) {
  const word = pieceWord(form);
  return (
    <>
      <Text style={font(700, 15)}>What do you call one?</Text>
      <View style={styles.chips}>
        {PIECES.map((p) => (
          <FoodChip key={p.value} label={p.label} selected={form.piece === p.value} onPress={() => onPiece(p.value)} testID={`custom-piece-${p.value}`} />
        ))}
      </View>
      {form.piece === 'own' ? (
        <FoodInput
          testID="custom-ownWord"
          accessibilityLabel="Your own word for one"
          value={form.ownWord}
          onChangeText={(v) => onChange('ownWord', v)}
          autoCapitalize="none"
          style={[font(500, 17), styles.input, errors.ownWord ? styles.inputError : null]}
        />
      ) : null}
      {errors.ownWord ? (
        <ErrorText testID="custom-ownWord-error" code="custom_food_invalid">
          {errors.ownWord}
        </ErrorText>
      ) : null}
      <Text style={font(700, 15)}>{`Weight of 1 ${word}`}</Text>
      <View style={styles.inputRow}>
        <FoodInput
          testID="custom-weight"
          accessibilityLabel={`Weight of 1 ${word} in grams`}
          value={form.weight}
          onChangeText={(v) => onChange('weight', v)}
          {...decimalKeys()}
          wrapStyle={styles.flex}
          style={[font(500, 17), styles.input, errors.weight ? styles.inputError : null]}
        />
        <Text style={[font(700, 14), foodText.muted]}>g</Text>
      </View>
      {errors.weight ? (
        <ErrorText testID="custom-weight-error" code="custom_food_invalid">
          {errors.weight}
        </ErrorText>
      ) : (
        <Text style={[font(500, 13), foodText.muted]}>{`Needed, so you can log it by the ${word} or in grams.`}</Text>
      )}
    </>
  );
}

/**
 * Calories, protein, carbs and fat, two to a row, and the piece check line under them. At large text one to a row, in
 * the same order: half a card is too narrow there ("Calori / es", and "kcal" ended up on top of the number).
 */
function MainGrid(common: Common) {
  const check = pieceCheckLine(common.form);
  const rows = isLargeText(common.fontScale ?? 1) ? MAIN_NUMBERS.map((f) => [f]) : [MAIN_NUMBERS.slice(0, 2), MAIN_NUMBERS.slice(2, 4)];
  return (
    <>
      {rows.map((row) => (
        <View key={row[0]?.key} style={styles.gridRow}>
          {row.map((f) => (
            <View key={f.key} style={styles.flex}>
              <NumberInput field={f} {...common} />
            </View>
          ))}
        </View>
      ))}
      {check ? (
        <Text style={[font(500, 13), foodText.muted]} testID="custom-piece-check">
          {check}
        </Text>
      ) : null}
    </>
  );
}

/**
 * A form filled from a label photo (label photo drawing-v2, panel 5): ONE main card with what the numbers are for and,
 * under a thin line, the four main numbers. "An amount" needs no heading (the "Values per" row above says it); "1 piece"
 * keeps today's heading. Use with `<NutrientCards withoutMain />` for "More from the label".
 */
export function LabelNumbersCard({ scheme, onUnit, onMode, onPiece, ...common }: Common & Pick<PerCardProps, 'onUnit' | 'onMode' | 'onPiece' | 'scheme'>) {
  const { form, errors, onChange, marks, fontScale } = common;
  return (
    <Card variant="hero" style={styles.block} testID="custom-label-main">
      <Segment testID="custom-mode" options={MODES} value={form.mode} onChange={onMode} />
      {form.mode === 'piece' ? pieceFields({ form, errors, onChange, onPiece }) : amountFields({ form, errors, onChange, onUnit, marks, scheme, fontScale })}
      <Divider />
      {form.mode === 'piece' ? (
        <Text style={font(800, 17)} accessibilityRole="header">
          {numbersHeading(form)}
        </Text>
      ) : null}
      <MainGrid {...common} />
    </Card>
  );
}

/**
 * Calories, protein, carbs and fat in an even 2-column grid, then "More from the label". `natural`: the natural-sugar note.
 * `withoutMain`: only "More from the label" (the main numbers are in LabelNumbersCard).
 */
export function NutrientCards({ natural, scheme, moreOpen = false, onToggleMore, withoutMain = false, ...common }: Common & { natural: number | null; scheme: ThemeName; moreOpen?: boolean; onToggleMore?: () => void; withoutMain?: boolean }) {
  // Folded away until asked for, but never hides a number the person typed, a problem with one, or a box marked Check.
  const used = MORE_NUMBERS.some((f) => common.form[f.key] !== '' || common.errors[f.key] || common.marks?.check.includes(f.key));
  const open = moreOpen || used;
  return (
    <>
      {withoutMain ? null : (
        <View style={[painterCardStyle('l1', scheme), styles.block]} testID="custom-main">
          <Text style={font(800, 17)} accessibilityRole="header">
            {numbersHeading(common.form)}
          </Text>
          <MainGrid {...common} />
        </View>
      )}
      <View style={[painterCardStyle('l1', scheme), styles.block]} testID="custom-more">
        <Pressable onPress={onToggleMore} disabled={used} accessibilityRole="button" accessibilityState={{ expanded: open, disabled: used }} accessibilityLabel="More from the label" testID="custom-more-toggle" style={styles.moreHead}>
          <Text style={foodText.overline}>More from the label</Text>
          <Text style={foodText.overline}>{open ? '–' : '+'}</Text>
        </Pressable>
        {open
          ? MORE_NUMBERS.map((f) => <NumberInput key={f.key} field={f} {...common} />)
          : null}
        {open && natural !== null ? (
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
  moreHead: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  field: { gap: 6 },
  gridRow: { flexDirection: 'row', gap: 12 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  perRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  perInput: { minHeight: 56, textAlign: 'center' },
  unitWrap: { width: 112 },
  unitWrapLarge: { flexShrink: 1, maxWidth: '100%' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14 },
  // A box the photo left empty and marked: the calm warning edge (danger stays for a real mistake).
  inputCheck: { borderColor: palette.warning },
  inputError: { borderColor: palette.danger },
  labelRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  inlineTag: { paddingRight: 6 },
});
