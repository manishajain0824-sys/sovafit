import { StyleSheet, Text, View } from 'react-native';
import { percentsFromGrams } from '@caltracker/shared';
import { Card } from '@/components/ui/card';
import { softCornerImage } from '@/components/ui/painter-style';
import { macroCardColors } from '@/lib/recipe-look';
import { useLargeText } from '@/lib/use-large-text';
import { palette, TITLE_MAX_SCALE } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';

/**
 * One serving of a recipe on one card (drawing v3, screens 5 and 6): the calories, then protein, carbs and fat with
 * each one's share of the calories as a number and a bar. At large text the three stack, so no word breaks.
 */
export function MacroCard({ kcal, protein, carbs, fat }: { kcal: number; protein: number; carbs: number; fat: number }) {
  const large = useLargeText();
  const { scheme, colors } = useTheme();
  const shade = macroCardColors(scheme, colors);
  const edge = (key: string) => (key === 'fat' && shade.fatEdge ? { borderWidth: 1, borderColor: shade.fatEdge } : null);
  const grams = { protein: Math.round(protein), carbs: Math.round(carbs), fat: Math.round(fat) };
  const percents = percentsFromGrams(grams);
  const macros = [
    { key: 'protein', label: 'Protein' },
    { key: 'carbs', label: 'Carbs' },
    { key: 'fat', label: 'Fat' },
  ] as const;
  return (
    <Card variant="l1" accent testID="recipe-kcal" style={[styles.card, { backgroundImage: softCornerImage(scheme) }]}>
      <View style={styles.top}>
        <Text style={[foodText.title, styles.kcal]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={TITLE_MAX_SCALE}>
          {Math.round(kcal)}
          <Text style={font(800, 17)}> kcal</Text>
        </Text>
        <Text style={[foodText.overline, styles.per]}>Per serving</Text>
      </View>
      <View style={styles.divider} />
      <View style={large ? styles.stack : styles.row}>
        {macros.map((m) => (
          <View key={m.key} style={!large && styles.column} accessible accessibilityLabel={`${m.label} ${grams[m.key]} g, ${percents[m.key]}%`} testID={`recipe-macro-${m.key}`}>
            <View style={styles.head}>
              <View style={[styles.dot, { backgroundColor: shade[m.key] }, edge(m.key)]} />
              <Text style={[font(700, 13), styles.label]}>{m.label}</Text>
              <Text style={[font(700, 12), styles.percent]}>{percents[m.key]}%</Text>
            </View>
            <Text style={[font(800, 18), styles.grams]}>{grams[m.key]} g</Text>
            <View style={[styles.track, { backgroundColor: shade.track }]}>
              <View style={[styles.bar, { width: `${percents[m.key]}%`, backgroundColor: shade[m.key] }, edge(m.key)]} />
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10, paddingLeft: 20 },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 },
  kcal: { fontSize: 44, lineHeight: 50, fontVariant: ['lining-nums', 'tabular-nums'] },
  per: { paddingBottom: 6 },
  divider: { height: 1, backgroundColor: palette.line },
  row: { flexDirection: 'row', gap: 12 },
  stack: { gap: 12 },
  column: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  label: { flex: 1 },
  percent: { color: palette.text2 },
  grams: { marginTop: 4, fontVariant: ['lining-nums', 'tabular-nums'] },
  track: { marginTop: 6, height: 6, borderRadius: 3, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3 },
});
