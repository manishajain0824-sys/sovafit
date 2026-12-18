import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { RECIPE_CATEGORY_LABELS, recipeMetaLine, recipeTimesLine } from '@caltracker/shared';
import { isJustShared, type RecipeItem } from '@/lib/recipes-logic';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { CategoryChips } from './category-chips';
import { font } from './food-type';
import { PlateIcon, StarIcon } from './icons';

/**
 * One recipe of the list (mockup 6): a 64 px photo (or the plate), the name, "457 kcal · 44 g protein per serving", a
 * "Just shared" chip for coach recipes shared since I last looked, and a star to favourite it. The card opens the recipe.
 */
export function RecipeRow({
  recipe,
  photoUrl,
  seenAt,
  starred,
  onOpen,
  onStar,
}: {
  recipe: RecipeItem;
  photoUrl: string | undefined;
  seenAt: string | null;
  starred: boolean;
  onOpen: () => void;
  onStar: () => void;
}) {
  const { lift } = useTheme();
  const meta = recipeMetaLine(recipe.perServing);
  const times = recipeTimesLine(recipe.prepMinutes, recipe.cookMinutes);
  const fresh = isJustShared(recipe, seenAt);
  return (
    <View style={[styles.card, lift()]}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${recipe.name}, ${meta}${times ? `, ${times}` : ''}${recipe.categories.length > 0 ? `, ${recipe.categories.map((c) => RECIPE_CATEGORY_LABELS[c]).join(', ')}` : ''}${fresh ? ', just shared' : ''}`}
        accessibilityHint="Opens the recipe"
        testID={`recipe-${recipe.id}`}
        style={({ pressed }) => [styles.main, pressed && { opacity: pressedOpacity }]}
      >
        <View style={styles.thumb}>
          {photoUrl ? <Image source={{ uri: photoUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : recipe.photo ? null : <PlateIcon size={28} />}
        </View>
        <View style={styles.text}>
          <Text style={font(800, 16)} numberOfLines={2}>
            {recipe.name}
          </Text>
          <Text style={[font(500, 13), styles.meta]}>{meta}</Text>
          {times ? <Text style={[font(500, 13), styles.meta]}>{times}</Text> : null}
          <CategoryChips categories={recipe.categories} />
          {fresh ? (
            <View style={styles.chip}>
              <Text style={[font(800, 12), styles.chipText]}>Just shared</Text>
            </View>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        onPress={onStar}
        accessibilityRole="button"
        accessibilityLabel={starred ? `Remove ${recipe.name} from favourites` : `Add ${recipe.name} to favourites`}
        accessibilityState={{ selected: starred }}
        testID={`recipe-star-${recipe.id}`}
        hitSlop={4}
        style={({ pressed }) => [styles.star, pressed && { opacity: pressedOpacity }]}
      >
        <StarIcon filled={starred} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.card, backgroundColor: palette.card, paddingRight: 4 },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  thumb: { width: 64, height: 64, borderRadius: 14, overflow: 'hidden', backgroundColor: palette.fill, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  meta: { color: palette.text2 },
  chip: { alignSelf: 'flex-start', marginTop: 4, minHeight: 24, paddingHorizontal: 10, borderRadius: 999, backgroundColor: palette.fill, justifyContent: 'center' },
  chipText: { color: palette.text },
  star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
