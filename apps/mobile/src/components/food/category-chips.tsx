import { StyleSheet, Text, View } from 'react-native';
import { RECIPE_CATEGORY_LABELS, type RecipeCategory } from '@caltracker/shared';
import { palette } from '@/theme/theme';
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

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { alignSelf: 'flex-start', minHeight: 24, paddingHorizontal: 10, borderRadius: 999, backgroundColor: palette.fill, justifyContent: 'center' },
  text: { color: palette.text },
});
