import { StyleSheet, Text, View } from 'react-native';
import { RECIPE_CATEGORY_LABELS, type RecipeCategory } from '@caltracker/shared';
import { palette } from '@/theme/theme';
import { font } from './food-type';

/**
 * A small label for the categories a recipe is in ("Vegetarian"). Nothing when it has none. `outlined` adds the
 * hairline the recipe page's pills have (approved drawing, 24 Dec 2026) and the list's cards too (30 Dec 2026).
 * `page` is the recipe page's pill size: smaller words, a little taller and closer together (drawing, 29 Dec 2026).
 * `maxScale`: the largest text size the labels follow.
 */
export function CategoryChips({ categories, outlined = false, page = false, maxScale }: { categories: readonly RecipeCategory[]; outlined?: boolean; page?: boolean; maxScale?: number }) {
  if (categories.length === 0) return null;
  return (
    <View style={[styles.row, page && styles.pageRow]}>
      {categories.map((c) => (
        <View key={c} style={[styles.chip, outlined && styles.outlined, page && styles.pagePill]} testID={`recipe-category-${c}`}>
          <Text style={[font(800, page ? 11.5 : 12), styles.text]} maxFontSizeMultiplier={maxScale}>
            {RECIPE_CATEGORY_LABELS[c]}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { alignSelf: 'flex-start', minHeight: 24, paddingHorizontal: 10, borderRadius: 999, backgroundColor: palette.fill, justifyContent: 'center' },
  outlined: { borderWidth: 1, borderColor: palette.divider },
  pageRow: { gap: 5 },
  pagePill: { minHeight: 27, paddingHorizontal: 9 },
  text: { color: palette.text },
});
