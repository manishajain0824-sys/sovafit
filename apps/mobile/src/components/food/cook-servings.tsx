import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { COOK_SERVINGS } from '@caltracker/shared';
import { Card } from '@/components/ui';
import { recipePageLook } from '@/components/ui/painter-recipe';
import { servingLine, servingsBoxWidth } from '@/lib/recipes-logic';
import { isLargeText, keepUnitTogether, stackWhenLarge, stackedFill } from '@/lib/large-text';
import { pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';

/**
 * The recipe page's one servings card (drawing-v10, 29 Dec 2026): what 1 serving weighs, and how many to prepare. The
 * page owns the number and scales the ingredients; it never changes what "Log 1 serving" logs.
 */
export function PrepareServings({ gramsPerServing, cook, onStep }: { gramsPerServing: number; cook: number; onStep: (direction: 1 | -1) => void }) {
  const { scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const large = isLargeText(fontScale);
  const look = recipePageLook(scheme);
  const number = String(Math.round(cook * 100) / 100);
  return (
    <Card variant="row" testID="recipe-cook-servings" style={[styles.row, look.servings, stackWhenLarge(large)]}>
      <View style={[styles.flex, stackedFill(large)]}>
        <Text style={font(800, 16)}>Servings to prepare</Text>
        <Text style={[font(500, 12.5), foodText.muted]} testID="recipe-serving-line">
          {keepUnitTogether(servingLine(gramsPerServing))}
        </Text>
      </View>
      <View style={[look.stepper, large && styles.stepperUnder]}>
        <Pressable
          onPress={() => onStep(-1)}
          hitSlop={2}
          accessibilityRole="button"
          accessibilityLabel="Fewer servings to prepare"
          accessibilityState={{ disabled: cook <= COOK_SERVINGS.min }}
          testID="recipe-cook-less"
          style={({ pressed }) => [look.stepButton, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={font(800, 22)} maxFontSizeMultiplier={1.4}>−</Text>
        </Pressable>
        <Text
          style={[font(800, 19), styles.number, { width: servingsBoxWidth(number, fontScale) }]}
          accessibilityLabel={`${number} servings to prepare`}
          testID="recipe-cook-number"
        >
          {number}
        </Text>
        <Pressable
          onPress={() => onStep(1)}
          hitSlop={2}
          accessibilityRole="button"
          accessibilityLabel="More servings to prepare"
          accessibilityState={{ disabled: cook >= COOK_SERVINGS.max }}
          testID="recipe-cook-more"
          style={({ pressed }) => [look.stepButton, pressed && { opacity: pressedOpacity }]}
        >
          <Text style={font(800, 22)} maxFontSizeMultiplier={1.4}>+</Text>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { gap: 12 },
  // Large text: the stepper sits under the words, as wide as itself.
  stepperUnder: { alignSelf: 'flex-start' },
  number: { textAlign: 'center', fontVariant: ['lining-nums', 'tabular-nums'] },
});
