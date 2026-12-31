import type { ReactNode } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { RECIPE_CATEGORY_LABELS, libraryNumbersLine, recipeMetaLine, recipeTimesLine, type CoachMeal } from '@caltracker/shared';
import { ClockIcon } from '@/components/forms/form-icons';
import { Card } from '@/components/ui/card';
import { softCornerImage } from '@/components/ui/painter-style';
import { isJustShared, type RecipeItem } from '@/lib/recipes-logic';
import { useLargeText } from '@/lib/use-large-text';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { CategoryChips } from './category-chips';
import { font } from './food-type';
import { PlateIcon, StarIcon } from './icons';

/** The card's words stop growing here, so a name or a number never breaks inside a word on a phone. */
export const RECIPE_CARD_TEXT_MAX = 2.5;

/**
 * One recipe of the list (roomy card, MJ 30 Dec 2026): photo (or the plate) beside the name with the star in the corner,
 * then "457 kcal · 44 g protein per serving" and the times across the full width, a hairline, and the tags. "Just shared"
 * marks a coach recipe shared since I last looked. At large text the name moves under the photo. The card opens the recipe.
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
  const large = useLargeText();
  const meta = recipeMetaLine(recipe.perServing);
  const times = recipeTimesLine(recipe.prepMinutes, recipe.cookMinutes);
  const fresh = isJustShared(recipe, seenAt);
  return (
    <ListCard
      id={recipe.id}
      name={recipe.name}
      label={`${recipe.name}, ${meta}${times ? `, ${times}` : ''}${recipe.categories.length > 0 ? `, ${recipe.categories.map((c) => RECIPE_CATEGORY_LABELS[c]).join(', ')}` : ''}${fresh ? ', just shared' : ''}`}
      testID={`recipe-${recipe.id}`}
      photoUrl={photoUrl}
      hasPhoto={recipe.photo !== null}
      large={large}
      onOpen={onOpen}
      corner={
        <Pressable
          onPress={onStar}
          accessibilityRole="button"
          accessibilityLabel={starred ? `Remove ${recipe.name} from favorites` : `Add ${recipe.name} to favorites`}
          accessibilityState={{ selected: starred }}
          testID={`recipe-star-${recipe.id}`}
          hitSlop={4}
          style={({ pressed }) => [styles.star, pressed && { opacity: pressedOpacity }]}
        >
          <StarIcon filled={starred} size={large ? 40 : 22} />
        </Pressable>
      }
    >
      <View>
        <Text style={[font(700, 14), styles.numbers]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
          {meta}
        </Text>
        {times ? (
          <View style={styles.times}>
            {large ? null : <ClockIcon size={15} color={palette.text2} />}
            <Text style={[font(500, 13), styles.meta]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
              {times}
            </Text>
          </View>
        ) : null}
      </View>
      {recipe.categories.length > 0 ? (
        <>
          <View style={styles.divider} testID={`recipe-divider-${recipe.id}`} />
          <CategoryChips categories={recipe.categories} outlined maxScale={RECIPE_CARD_TEXT_MAX} />
        </>
      ) : null}
      {fresh ? <JustShared /> : null}
    </ListCard>
  );
}

function JustShared() {
  return (
    <View style={styles.chip}>
      <Text style={[font(800, 12), styles.chipText]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
        Just shared
      </Text>
    </View>
  );
}

/**
 * A quick recipe (coach Meal) in the same list, on the same card: photo, name and only the numbers the coach typed
 * (never "0 kcal"). No star: favorites are for recipes. The card opens the Meal's own page.
 */
export function MealRecipeRow({ meal, photoUrl, fresh, onOpen }: { meal: CoachMeal; photoUrl: string | undefined; fresh: boolean; onOpen: () => void }) {
  const large = useLargeText();
  const meta = libraryNumbersLine(meal.macros.calories, meal.macros.protein);
  return (
    <ListCard
      id={meal.id}
      name={meal.name}
      label={[meal.name, meta, fresh ? 'just shared' : null].filter(Boolean).join(', ')}
      testID={`coach-meal-${meal.name}`}
      photoUrl={photoUrl}
      hasPhoto={meal.photo !== null}
      large={large}
      onOpen={onOpen}
    >
      {meta ? (
        <Text style={[font(700, 14), styles.numbers]} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
          {meta}
        </Text>
      ) : null}
      {fresh ? <JustShared /> : null}
    </ListCard>
  );
}

/** The card itself: the kit's accent card, one press target for the recipe and whatever sits in the top right corner. */
function ListCard({
  id,
  name,
  label,
  testID,
  photoUrl,
  hasPhoto,
  large,
  onOpen,
  corner,
  children,
}: {
  id: string;
  name: string;
  label: string;
  testID: string;
  photoUrl: string | undefined;
  /** A photo that has no URL yet draws an empty box, not the plate. */
  hasPhoto: boolean;
  large: boolean;
  onOpen: () => void;
  corner?: ReactNode;
  children: ReactNode;
}) {
  const { scheme } = useTheme();
  return (
    <Card variant="l1" accent testID={`recipe-card-${id}`} style={[styles.card, { backgroundImage: softCornerImage(scheme) }]}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Opens the recipe"
        testID={testID}
        style={({ pressed }) => [styles.main, pressed && { opacity: pressedOpacity }]}
      >
        <View style={large ? styles.headLarge : styles.head}>
          <View style={[styles.thumb, large && styles.thumbLarge]}>
            {photoUrl ? (
              <Image source={{ uri: photoUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
            ) : hasPhoto ? null : (
              <PlateIcon size={large ? 42 : 28} />
            )}
          </View>
          <Text style={[font(800, 17), styles.name, !large && styles.nameBeside]} numberOfLines={large ? undefined : 2} maxFontSizeMultiplier={RECIPE_CARD_TEXT_MAX}>
            {name}
          </Text>
          {large || !corner ? null : <View style={styles.cornerSpace} />}
        </View>
        {children}
      </Pressable>
      {corner ? <View style={styles.corner}>{corner}</View> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 0, gap: 0 },
  main: { paddingVertical: 16, paddingLeft: 18, paddingRight: 16, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  headLarge: { gap: 12 },
  thumb: { width: 64, height: 64, borderRadius: 14, overflow: 'hidden', backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider, alignItems: 'center', justifyContent: 'center' },
  thumbLarge: { width: 96, height: 96 },
  name: { lineHeight: 23 },
  nameBeside: { flex: 1 },
  cornerSpace: { width: 14 },
  corner: { position: 'absolute', top: 8, right: 6 },
  star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  numbers: { lineHeight: 20 },
  times: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  meta: { flexShrink: 1, color: palette.text2 },
  divider: { height: 1, backgroundColor: palette.divider },
  chip: { alignSelf: 'flex-start', minHeight: 24, paddingHorizontal: 10, borderRadius: 999, backgroundColor: palette.fill, borderWidth: 1, borderColor: palette.divider, justifyContent: 'center' },
  chipText: { color: palette.text },
});
