import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { amountText, parseAmount } from '@caltracker/shared';
import { Button, Card } from '@/components/ui';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { accentWashImage } from '@/components/ui/painter-style';
import { isLargeText, keepGroupsTogether, keepUnitTogether, stackWhenLarge, stackedFill } from '@/lib/large-text';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { kcalNumber, logLabel, macroTileText, scaledNumbers, servingLine, servingsBoxWidth, stepServings, type RecipeItem } from '@/lib/recipes-logic';
import { contentMaxWidth, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { FoodInput } from './food-input';
import { font, foodText } from './food-type';
import { useKeyboardHeight } from './shopping-parts';

/**
 * "Log a different amount" on the recipe page: how many servings to log (half steps or typed), with the numbers for that
 * amount. "Log N servings" hands the number to the page, which then asks which meal.
 */
export function RecipeAmountSheet({ visible, recipe, onClose, onDismiss, onLog }: { visible: boolean; recipe: RecipeItem; onClose: () => void; onDismiss: () => void; onLog: (servings: number) => void }) {
  const { scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const large = isLargeText(fontScale);
  const keyboard = useKeyboardHeight();
  const [value, setValue] = useState(amountText(1));
  const servings = parseAmount(value);
  const shown = servings === null ? null : scaledNumbers(recipe, servings);
  const step = (direction: 1 | -1) => setValue(String(stepServings(servings ?? 0, direction)));
  return (
    <BottomSheet visible={visible} onClose={onClose} onDismiss={onDismiss} dragToDismiss="handle" sheetTestID="recipe-amount" bottomPad={{ extra: 16 }} sheetStyle={styles.sheet}>
      <View style={styles.grab} accessibilityElementsHidden importantForAccessibility="no" />
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.column, { paddingBottom: keyboard }]} keyboardShouldPersistTaps="handled">
        <Text style={foodText.heading} accessibilityRole="header">
          {recipe.name}
        </Text>
        <Card variant="row" testID="recipe-servings-card" style={[styles.row, { backgroundImage: accentWashImage(scheme) }, stackWhenLarge(large)]}>
          <View style={[styles.flex, stackedFill(large)]}>
            <Text style={font(800, 16)}>How many servings?</Text>
            <Text style={[font(500, 13), foodText.muted]} testID="recipe-amount-serving-line">
              {keepUnitTogether(servingLine(recipe.gramsPerServing))}
            </Text>
          </View>
          <View style={styles.stepper}>
            <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel="Fewer servings" testID="recipe-less" style={({ pressed }) => [styles.step, pressed && { opacity: pressedOpacity }]}>
              <Text style={font(800, 24)} maxFontSizeMultiplier={1.4}>−</Text>
            </Pressable>
            <FoodInput
              testID="recipe-servings"
              accessibilityLabel="Servings"
              value={value}
              onChangeText={setValue}
              // A tap selects the number, so typing replaces it (as the editor's amount boxes; 28 Dec 2026).
              selectTextOnFocus
              {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
              wrapStyle={{ width: servingsBoxWidth(value, fontScale) }}
              style={[font(800, 22), styles.amount]}
            />
            <Pressable onPress={() => step(1)} accessibilityRole="button" accessibilityLabel="More servings" testID="recipe-more" style={({ pressed }) => [styles.step, pressed && { opacity: pressedOpacity }]}>
              <Text style={font(800, 24)} maxFontSizeMultiplier={1.4}>+</Text>
            </Pressable>
          </View>
        </Card>
        <View style={styles.numbers}>
          <Text style={[font(800, 22), styles.num]} testID="recipe-amount-kcal">
            {`${kcalNumber(shown?.kcal)} kcal`}
          </Text>
          <Text style={[font(500, 14), foodText.muted]} testID="recipe-amount-macros">
            {keepGroupsTogether(`Protein ${macroTileText(shown?.protein)} · Carbs ${macroTileText(shown?.carbs)} · Fat ${macroTileText(shown?.fat)}`)}
          </Text>
        </View>
        <Button title={servings === null ? 'Log servings' : logLabel(servings)} disabled={servings === null} onPress={() => servings !== null && onLog(servings)} testID="recipe-log-amount" oneLine />
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { backgroundColor: palette.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 8, paddingHorizontal: 16, maxHeight: '100%' },
  grab: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: palette.line, marginBottom: 12 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  column: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center', gap: 12 },
  flex: { flex: 1 },
  row: { gap: 12, padding: 14, paddingLeft: 20 },
  // No gap: the servings box itself keeps the number 14 px from each button (servingsBoxWidth).
  stepper: { flexDirection: 'row', alignItems: 'center' },
  step: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.card, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  amount: { textAlign: 'center', minHeight: 44, padding: 0 },
  numbers: { alignItems: 'center', gap: 2 },
  num: { fontVariant: ['lining-nums', 'tabular-nums'] },
});
