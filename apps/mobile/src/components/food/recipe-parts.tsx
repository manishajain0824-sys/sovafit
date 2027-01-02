// The pieces a recipe page is made of, shared by my recipe page and another member's (drawing v3, screens 5 and 6).
import { Fragment, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { recipeStepRuns } from '@caltracker/shared';
import { Card } from '@/components/ui';
import { STEP_NUMBER_MAX_SCALE, stepDotSize, stepLayout } from '@/lib/large-text';
import { nameFit, nameWords } from '@/lib/recipes-logic';
import { palette } from '@/theme/theme';
import { font, foodText, runFont } from './food-type';

/** The recipe's name in the serif, made smaller only when its longest word would not fit on one line. */
export function FitName({ name }: { name: string }) {
  const [word, setWord] = useState<number | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const fit = nameFit(word, width);
  return (
    <>
      {/* Measures the name's words, one to a line on a line wide enough for any word. Never shown, read out or tapped. */}
      <View style={styles.nameMeasure} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
        <Text
          style={[foodText.title, styles.nameMeasureText]}
          onTextLayout={(e) => setWord(e.nativeEvent.lines.reduce((w, l) => Math.max(w, l.width), 0))}
          testID="recipe-name-measure"
        >
          {nameWords(name).join('\n')}
        </Text>
      </View>
      <Text
        style={[foodText.title, fit < 1 && { fontSize: foodText.title.fontSize * fit, lineHeight: foodText.title.lineHeight * fit }]}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessibilityRole="header"
        testID="recipe-name"
      >
        {name}
      </Text>
    </>
  );
}

/** The ingredients with their weights, under a small heading. */
export function IngredientList({ title, rows }: { title: string; rows: readonly { key: string; name: string; brand: string | null; grams: number }[] }) {
  return (
    <View style={styles.group} testID="recipe-ingredients">
      <Text style={[foodText.overline, styles.label]} accessibilityRole="header">
        {title}
      </Text>
      <Card variant="l1" style={styles.list}>
        {rows.map((i, k) => (
          <Fragment key={i.key}>
            {k > 0 ? <View style={styles.divider} /> : null}
            <View style={styles.ingRow}>
              <Text style={[font(500, 16), styles.flex]}>{i.brand ? `${i.name} (${i.brand})` : i.name}</Text>
              <Text style={[font(800, 16), styles.num]}>{Math.round(i.grams)} g</Text>
            </View>
          </Fragment>
        ))}
      </Card>
    </View>
  );
}

/** "How to make it": numbered steps with their bold and italic words. */
export function RecipeSteps({ steps }: { steps: ReturnType<typeof recipeStepRuns> }) {
  const { fontScale } = useWindowDimensions();
  // Large text: each step's number sits above its words (null at normal sizes, where the styles below stay as drawn).
  const stacked = stepLayout(fontScale);
  return (
    <View style={styles.group} testID="recipe-how-to">
      <Text style={[foodText.overline, styles.label]} accessibilityRole="header">
        How to make it
      </Text>
      <Card variant="l1" style={[styles.steps, stacked?.list]}>
        {steps.map((s, i) => (
          <View key={i} style={[styles.stepRow, stacked?.row]}>
            <View style={[styles.stepDot, stepDotSize(fontScale)]}>
              <Text style={[font(800, 13), styles.num]} maxFontSizeMultiplier={STEP_NUMBER_MAX_SCALE}>{i + 1}</Text>
            </View>
            <Text style={[font(500, 16), styles.stepText, stacked?.text]}>
              {s.map((r, k) => (r.bold || r.italic ? <Text key={k} style={runFont(r, 16)}>{r.text}</Text> : r.text))}
            </Text>
          </View>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  nameMeasure: { position: 'absolute', left: 0, top: 0, width: 4000, opacity: 0 },
  nameMeasureText: { alignSelf: 'flex-start' },
  // A label sits 18 after what is above it (14 + 4) and 8 over its own card.
  group: { gap: 8, marginTop: 4 },
  label: { marginHorizontal: 4 },
  list: { gap: 0, paddingVertical: 4 },
  ingRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  divider: { height: 1, backgroundColor: palette.divider },
  // Sans, lining digits (owner v43): numbers never use the serif.
  num: { fontVariant: ['lining-nums', 'tabular-nums'] },
  steps: { gap: 10 },
  stepRow: { flexDirection: 'row', gap: 12 },
  stepDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: palette.fill, borderWidth: 1, borderColor: palette.divider, alignItems: 'center', justifyContent: 'center' },
  stepText: { flex: 1, lineHeight: 22, paddingTop: 2 },
});
