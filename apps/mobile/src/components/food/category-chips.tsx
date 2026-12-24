import { Pressable, StyleSheet, Text, View } from 'react-native';
import { RECIPE_CATEGORIES, RECIPE_CATEGORY_LABELS, type RecipeCategory } from '@caltracker/shared';
import { palette, pressedOpacity } from '@/theme/theme';
import { font } from './food-type';

/** A small label for the categories a recipe is in ("Vegetarian"). Nothing when it has none. */
export function CategoryChips({ categories }: { categories: readonly RecipeCategory[] }) {
  if (categories.length === 0) return null;
  return (
    <View style={styles.row}>
      {categories.map((c) => (
        <View key={c} style={styles.chip} testID={`recipe-category-${c}`}>
          <Text style={[font(800, 12), styles.text]}>{RECIPE_CATEGORY_LABELS[c]}</Text>
        </View>
      ))}
    </View>
  );
}

/** One toggle chip per category: the list's filter (one at a time) and the editor's picker (any). Selected = outlined and filled. */
export function CategoryToggles({
  selected,
  onToggle,
  max,
  label,
  testIDPrefix,
}: {
  selected: readonly RecipeCategory[];
  onToggle: (c: RecipeCategory) => void;
  /** With this many picked, the others stop answering taps (as on the coach website). */
  max?: number;
  label: string;
  testIDPrefix: string;
}) {
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {RECIPE_CATEGORIES.map((c) => {
        const on = selected.includes(c);
        const full = !on && max !== undefined && selected.length >= max;
        return (
          <Pressable
            key={c}
            onPress={() => onToggle(c)}
            disabled={full}
            accessibilityRole="button"
            accessibilityState={{ selected: on, disabled: full }}
            accessibilityLabel={RECIPE_CATEGORY_LABELS[c]}
            testID={`${testIDPrefix}-${c}`}
            style={({ pressed }) => [styles.toggle, on && styles.toggleOn, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[font(700, 14), styles.text]}>{RECIPE_CATEGORY_LABELS[c]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { alignSelf: 'flex-start', minHeight: 24, paddingHorizontal: 10, borderRadius: 999, backgroundColor: palette.fill, justifyContent: 'center' },
  text: { color: palette.text },
  toggle: { minHeight: 44, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1.5, borderColor: palette.line, justifyContent: 'center' },
  toggleOn: { borderColor: palette.text, backgroundColor: palette.fill },
});
