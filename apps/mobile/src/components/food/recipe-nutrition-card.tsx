import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { calorieSplit } from '@caltracker/shared';
import { Card } from '@/components/ui';
import { recipePageLook } from '@/components/ui/painter-recipe';
import { isLargeText, numberFit, stackWhenLarge, stackedFill } from '@/lib/large-text';
import { kcalNumber, macroTileText } from '@/lib/recipes-logic';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { RecipeMicros, type RecipeMicroRow } from './recipe-micros';

const MACROS = [
  ['protein', 'Protein'],
  ['carbs', 'Carbs'],
  ['fat', 'Fat'],
] as const;

/**
 * The recipe page's one nutrition card (drawing-v10, 29 Dec 2026), always for ONE serving: the calories, then Protein,
 * Carbs and Fat in three equal columns, each with its share of the calories and a bar filled to that share. Under them,
 * the micronutrients, closed (a recipe cached before they were read has none).
 */
export function RecipeNutritionCard({ kcal, protein, carbs, fat, micros }: { kcal: number; protein: number; carbs: number; fat: number; micros?: readonly RecipeMicroRow[] }) {
  const { scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const large = isLargeText(fontScale);
  const look = recipePageLook(scheme);
  const grams = { protein, carbs, fat };
  const split = calorieSplit(grams);
  return (
    <Card variant="l1" testID="recipe-kcal-card" style={look.nutrition}>
      <View pointerEvents="none" style={look.nutritionLine.clip}>
        <View style={look.nutritionLine.line} />
      </View>
      <View style={styles.head}>
        <Text style={[foodText.title, styles.kcal]} testID="recipe-kcal" accessibilityLabel={`${kcal} kilocalories`} {...numberFit(large)}>
          {kcalNumber(kcal)}
          <Text style={[font(800, 20), styles.num]}> kcal</Text>
        </Text>
        <Text style={foodText.overline}>Per serving</Text>
      </View>
      <View style={styles.rule} />
      <View style={[styles.macros, stackWhenLarge(large)]}>
        {MACROS.map(([key, label]) => (
          <View key={key} testID={`recipe-macro-${key}`} style={[styles.macro, stackedFill(large)]}>
            {/* The share drops under the name where a column is too narrow for both (small phones, bigger text). */}
            <View style={styles.labelRow}>
              <View style={styles.name}>
                <View style={[styles.dot, look.macro[key]]} />
                <Text style={[font(700, 12.5), styles.text]}>{label}</Text>
              </View>
              <Text style={[font(700, 11.5), styles.share]} testID={`recipe-share-${key}`}>
                {`${split[key].percent}%`}
              </Text>
            </View>
            <Text style={[font(800, 18), styles.num]} {...numberFit(large)}>
              {macroTileText(grams[key])}
            </Text>
            <View style={[styles.track, { backgroundColor: look.track }]}>
              <View style={[styles.bar, look.macro[key], { width: `${split[key].percent}%` }]} testID={`recipe-bar-${key}`} />
            </View>
          </View>
        ))}
      </View>
      {micros ? <RecipeMicros rows={micros} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 8, paddingBottom: 8 },
  // Serif with lining digits, as drawn for this one big number.
  kcal: { fontSize: 54, lineHeight: 58, fontVariant: ['lining-nums', 'tabular-nums'] },
  rule: { height: 1, backgroundColor: palette.controlEdge },
  macros: { flexDirection: 'row', gap: 16, marginTop: 11 },
  macro: { flex: 1 },
  labelRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 4 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  text: { color: palette.text },
  share: { color: palette.text2, fontVariant: ['lining-nums', 'tabular-nums'] },
  num: { marginTop: 1, marginBottom: 6, color: palette.text, fontVariant: ['lining-nums', 'tabular-nums'] },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3 },
});
