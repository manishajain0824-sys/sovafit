import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { LARGE_TEXT_SCALE } from '@/lib/large-text';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { servingDisplay, stepAmountFor, type ServingOption } from '@caltracker/shared';
import { inputFill, palette, pressedOpacity, space } from '@/theme/theme';
import { FoodInput } from './food-input';
import { FoodChip } from './food-ui';
import { font, foodText } from './food-type';

/**
 * Serving chips and the amount (half steps; 10 for g and ml): "how much did you have". `quantityText` is what is typed, so a half-typed
 * "1." never jumps; the buttons step from the number it reads as.
 */
export function AmountPicker({
  choices,
  serving,
  onServing,
  quantityText,
  onQuantityText,
  quantity,
  oneHeading = false,
}: {
  choices: readonly ServingOption[];
  serving: ServingOption;
  onServing: (s: ServingOption) => void;
  quantityText: string;
  onQuantityText: (t: string) => void;
  /** The typed amount as a number; null when it is not usable. */
  quantity: number | null;
  /** The serving box of a "+": chips and stepper under one "Amount" heading, no grams line. */
  oneHeading?: boolean;
}) {
  const step = (d: 1 | -1) => onQuantityText(String(stepAmountFor(quantity ?? 0, d, serving.label)));
  const chips = (
    <View style={styles.chips}>
      {choices.map((c) => {
        const on = c.label === serving.label;
        return (
          <FoodChip
            key={c.label}
            label={servingDisplay(c.label)}
            selected={on}
            onPress={() => onServing(c)}
            accessibilityLabel={`${servingDisplay(c.label)}, ${c.grams} grams`}
            testID={`serving-${c.label}`}
          />
        );
      })}
    </View>
  );
  const amountHeading = (
    <Text style={foodText.overline} accessibilityRole="header">
      Amount
    </Text>
  );
  const stepper = <AmountStepper label={`Amount of ${servingDisplay(serving.label)}`} value={quantityText} onChange={onQuantityText} onStep={step} />;
  const hint =
    quantity === null ? (
      <Text style={[font(500, 13), foodText.muted]} testID="amount-hint">
        Enter an amount above 0 (up to 5,000 g in total).
      </Text>
    ) : null;
  if (oneHeading) {
    return (
      <View style={styles.group}>
        {amountHeading}
        {chips}
        {stepper}
        {hint}
      </View>
    );
  }
  return (
    <View style={styles.wrap}>
      <View style={styles.group}>
        <Text style={foodText.overline} accessibilityRole="header">
          Serving
        </Text>
        {chips}
      </View>
      <View style={styles.group}>
        {/* The total sits on the heading's row; at large text it may drop under it. */}
        <View style={styles.headingRow}>
          {amountHeading}
          {quantity === null ? null : (
            <Text style={[font(500, 13), foodText.muted]} testID="amount-grams">{`${Math.round(quantity * serving.grams * 10) / 10} g in total`}</Text>
          )}
        </View>
        {stepper}
        {hint}
      </View>
    </View>
  );
}

/** − [amount] +, with the number typed or stepped. */
export function AmountStepper({ label, value, onChange, onStep }: { label: string; value: string; onChange: (t: string) => void; onStep: (d: 1 | -1) => void }) {
  return (
    <View style={styles.stepper}>
      <Pressable onPress={() => onStep(-1)} accessibilityRole="button" accessibilityLabel="Less" testID="amount-less" style={({ pressed }) => [styles.round, pressed && { opacity: pressedOpacity }]}>
        <Text style={font(800, 24)} maxFontSizeMultiplier={LARGE_TEXT_SCALE}>−</Text>
      </Pressable>
      <FoodInput
        testID="amount-input"
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
        wrapStyle={styles.amountWrap}
        style={[font(800, 22), styles.amount]}
      />
      <Pressable onPress={() => onStep(1)} accessibilityRole="button" accessibilityLabel="More" testID="amount-more" style={({ pressed }) => [styles.round, pressed && { opacity: pressedOpacity }]}>
        <Text style={font(800, 24)} maxFontSizeMultiplier={LARGE_TEXT_SCALE}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[6] },
  group: { gap: 10 },
  headingRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, rowGap: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: { width: 48, height: 48, borderRadius: 24, backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider, alignItems: 'center', justifyContent: 'center' },
  amountWrap: { flex: 1 },
  amount: { minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14, textAlign: 'center' },
});
