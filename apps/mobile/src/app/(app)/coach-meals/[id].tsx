import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FoodGroup, FoodSectionLabel } from '@/components/food/food-ui';
import { painterCardStyle } from '@/components/ui/painter-style';
import { foodText } from '@/components/food/food-type';
import { PlateIcon } from '@/components/food/icons';
import { Button, Screen } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { coachMealPhotoUrls } from '@/lib/coach-meals-api';
import { recipeLines, recipeMacroTiles, recipeSteps } from '@/lib/coach-recipes-logic';
import { isLargeText, numberFit, STEP_NUMBER_MAX_SCALE, stepDotSize, stepLayout } from '@/lib/large-text';
import { useFood } from '@/lib/use-food';
import { palette, space } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** Hero photo height, and the quiet block shown instead when there is no photo (FD2). */
const HERO = 280;
const NO_PHOTO = 150;

/**
 * A recipe from the coach (FD2, build 13): a full-width hero photo (or a quiet plate-and-fork block), "From <coach>",
 * the name as the screen title, four macro tiles ("—" when blank), one row per ingredient, numbered steps, and a pinned
 * copper "Log this meal" that opens the meal form filled in.
 */
export default function CoachMealScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { text, radius, scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  // From text scale 1.5 a step's number sits above its step, as on the recipe page (null below: as drawn).
  const stacked = stepLayout(fontScale);
  const large = isLargeText(fontScale);
  const food = useFood();
  // `day`: the day viewed on the Food tab when the list was opened from there; "Log this meal" saves to it.
  const { id, day } = useLocalSearchParams<{ id: string; day?: string }>();
  const meal = food?.coachMeals.find((m) => m.id === id) ?? null;
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);

  const path = meal?.photo?.path ?? null;
  useEffect(() => {
    if (!path) return;
    let alive = true;
    void coachMealPhotoUrls([path]).then((u) => alive && setPhotoUrl(u[path]));
    return () => {
      alive = false;
    };
  }, [path]);

  if (!food) return null;
  if (!meal) {
    return (
      <Screen>
        <Text style={text('body')} testID="coach-meal-gone">
          This recipe isn’t shared any more.
        </Text>
        <Button title="Back to recipes" onPress={() => (router.canGoBack() ? router.back() : router.replace('/recipes'))} />
      </Screen>
    );
  }

  const ingredients = recipeLines(meal.ingredients);
  const steps = recipeSteps(meal.howTo);
  const back = <BackButton testID="coach-meal-back" accessibilityLabel="Back to recipes" fallback="/recipes" style={[styles.back, { top: insets.top + space[2] }]} />;

  return (
    <Screen
      bleedTop
      footer={
        <Button title="Log this meal" testID="coach-meal-log" onPress={() => router.push({ pathname: '/food/meal', params: day ? { coachMealId: meal.id, day } : { coachMealId: meal.id } })} />
      }
    >
      {meal.photo ? (
        <View style={[styles.hero, { height: HERO + insets.top }]} accessibilityRole="image" accessibilityLabel={`${meal.name} photo`} testID="coach-meal-photo">
          {photoUrl ? <Image source={{ uri: photoUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
          {back}
        </View>
      ) : (
        <View style={[styles.hero, styles.placeholder, { height: NO_PHOTO + insets.top, paddingTop: insets.top }]} testID="coach-meal-no-photo">
          <PlateIcon size={44} />
          {back}
        </View>
      )}

      <View style={{ gap: space[3] }}>
        <View style={{ gap: space[1] }}>
          <Text style={text('caption')}>{food.coachName ? `From ${food.coachName}` : 'From your coach'}</Text>
          <Text style={foodText.title} accessibilityRole="header" testID="coach-meal-name">
            {meal.name}
          </Text>
        </View>
        <View style={[styles.tiles, { gap: space[2] }, large && styles.tilesLarge]}>
          {recipeMacroTiles(meal.macros).map((t) => (
            // One element per tile ("450 kcal"), so VoiceOver reads the number with its unit.
            <View
              key={t.key}
              accessible
              accessibilityLabel={`${t.value} ${t.unit}`}
              style={[styles.tile, painterCardStyle('tile', scheme), { padding: space[2], gap: 0, alignItems: 'center' }, large && styles.tileLarge]}
              testID={`coach-meal-${t.key}`}
            >
              <Text style={styles.tileNumber} {...numberFit(large)}>{t.value}</Text>
              <Text style={text('caption')} {...numberFit(large)}>{t.unit}</Text>
            </View>
          ))}
        </View>
      </View>

      {ingredients.length > 0 ? (
        <View testID="coach-meal-ingredients">
          <FoodSectionLabel>Ingredients</FoodSectionLabel>
          <FoodGroup>
            {ingredients.map((line, i) => (
              <Text key={`${i}-${line}`} style={[text('body'), styles.row]}>
                {line}
              </Text>
            ))}
          </FoodGroup>
        </View>
      ) : null}

      {steps.length > 0 ? (
        <View style={{ gap: space[2] }} testID="coach-meal-steps">
          <FoodSectionLabel>How to make it</FoodSectionLabel>
          <View style={[painterCardStyle('l1', scheme), { gap: space[3] }, stacked?.list]}>
          {steps.map((step, i) => (
            <View key={`${i}-${step}`} style={[styles.step, { gap: space[3] }, stacked?.row]} accessible accessibilityLabel={`Step ${i + 1}. ${step}`}>
              <View style={[styles.stepNumber, { borderRadius: radius.pill }, stepDotSize(fontScale, 24)]}>
                <Text style={[text('caption'), styles.stepNumberText]} maxFontSizeMultiplier={STEP_NUMBER_MAX_SCALE}>{i + 1}</Text>
              </View>
              <Text style={[text('body'), styles.flex, stacked?.text]}>{step}</Text>
            </View>
          ))}
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  // Full width: out past the Screen's 16 pt gutters, under the status bar. No border.
  hero: { marginHorizontal: -space[4], overflow: 'hidden', backgroundColor: palette.fill },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  back: { position: 'absolute', left: space[4] },
  tiles: { flexDirection: 'row' },
  tile: { flex: 1 },
  // At the largest text four in a row showed one digit each: 2 by 2.
  tilesLarge: { flexWrap: 'wrap' },
  tileLarge: { flexBasis: '45%', flexGrow: 1 },
  // Numbers in Bricolage 18/800 (FD2); the serif is only for the name.
  tileNumber: { ...foodText.heading },
  row: { paddingVertical: space[2.5], paddingHorizontal: space[4] },
  step: { flexDirection: 'row', alignItems: 'flex-start' },
  stepNumber: { width: 24, height: 24, marginTop: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.selectedTint },
  stepNumberText: { color: palette.text, fontVariant: ['tabular-nums'] },
  flex: { flex: 1 },
});
