import { StyleSheet, Text, View } from 'react-native';
import { RECIPE_CATEGORY_LABELS, type RecipeCategory } from '@caltracker/shared';
import { palette } from '@/theme/theme';
import { font } from './food-type';

/**
 * A small label for the categories a recipe is in ("Vegetarian"). Nothing when it has none. `outlined` is the recipe
 * page's pill: a hairline, a little taller and closer together (drawing, 29 Dec 2026); the lists keep the plain fill.
 */
export function CategoryChips({ categories, outlined = false }: { categories: readonly RecipeCategory[]; outlined?: boolean }) {
  if (categories.length === 0) return null;
  return (
    <View style={[styles.row, outlined && styles.outlinedRow]}>
      {categories.map((c) => (
        <View key={c} style={[styles.chip, outlined && styles.outlined]} testID={`recipe-category-${c}`}>
          <Text style={[font(800, outlined ? 11.5 : 12), styles.text]}>{RECIPE_CATEGORY_LABELS[c]}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { alignSelf: 'flex-start', minHeight: 24, paddingHorizontal: 10, borderRadius: 999, backgroundColor: palette.fill, justifyContent: 'center' },
  outlinedRow: { gap: 5 },
  outlined: { minHeight: 27, paddingHorizontal: 9, borderWidth: 1, borderColor: palette.divider },
  text: { color: palette.text },
});
