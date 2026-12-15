import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { servingDisplay, stepAmount, type ServingOption } from '@caltracker/shared';
import { chipOnEdge, chipOnFill, chipOnText, inputFill, palette, pressedOpacity } from '@/theme/theme';
import { FoodInput } from './food-input';
import { font, foodText } from './food-type';

/**
 * Serving chips and the amount (0.25 steps): "how much did you have". `quantityText` is what is typed, so a half-typed
 * "1." never jumps; the buttons step from the number it reads as.
 */
export function AmountPicker({
  choices,
  serving,
  onServing,
  quantityText,
  onQuantityText,
  quantity,
}: {
  choices: readonly ServingOption[];
  serving: ServingOption;
  onServing: (s: ServingOption) => void;
  quantityText: string;
  onQuantityText: (t: string) => void;
  /** The typed amount as a number; null when it is not usable. */
  quantity: number | null;
}) {
  const step = (d: 1 | -1) => onQuantityText(String(stepAmount(quantity ?? 0, d)));
  return (
    <View style={styles.wrap}>
      <Text style={foodText.overline} accessibilityRole="header">
        Serving
      </Text>
      <View style={styles.chips}>
        {choices.map((c) => {
          const on = c.label === serving.label;
          return (
            <Pressable
              key={c.label}
              onPress={() => onServing(c)}
              accessibilityRole="button"
              accessibilityLabel={`${servingDisplay(c.label)}, ${c.grams} grams`}
              accessibilityState={{ selected: on }}
              testID={`serving-${c.label}`}
              style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && { opacity: pressedOpacity }]}
            >
              <Text style={[font(700, 15), on && styles.chipOnText]}>{servingDisplay(c.label)}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={foodText.overline} accessibilityRole="header">
        Amount
      </Text>
      <View style={styles.stepper}>
        <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel="Less" testID="amount-less" style={({ pressed }) => [styles.round, pressed && { opacity: pressedOpacity }]}>
          <Text style={font(800, 24)}>−</Text>
        </Pressable>
        <FoodInput
          testID="amount-input"
          accessibilityLabel={`Amount of ${servingDisplay(serving.label)}`}
          value={quantityText}
          onChangeText={onQuantityText}
          {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
          wrapStyle={styles.amountWrap}
          style={[font(800, 22), styles.amount]}
        />
        <Pressable onPress={() => step(1)} accessibilityRole="button" accessibilityLabel="More" testID="amount-more" style={({ pressed }) => [styles.round, pressed && { opacity: pressedOpacity }]}>
          <Text style={font(800, 24)}>+</Text>
        </Pressable>
      </View>
      {quantity === null ? (
        <Text style={[font(500, 13), foodText.muted]} testID="amount-hint">
          Enter an amount above 0.
        </Text>
      ) : (
        <Text style={[font(500, 13), foodText.muted]} testID="amount-grams">{`${Math.round(quantity * serving.grams * 10) / 10} g in total`}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: chipOnFill, borderColor: chipOnEdge },
  chipOnText: { color: chipOnText },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: { width: 48, height: 48, borderRadius: 24, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  amountWrap: { flex: 1 },
  amount: { minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 14, textAlign: 'center' },
});
