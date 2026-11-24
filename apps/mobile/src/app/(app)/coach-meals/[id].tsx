import { useLocalSearchParams, useRouter } from 'expo-router';
import { Fragment, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { foodText } from '@/components/food/food-type';
import { PlateIcon } from '@/components/food/icons';
import { Button, Screen } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { coachMealPhotoUrls } from '@/lib/coach-meals-api';
import { recipeLines, recipeMacroTiles, recipeSteps } from '@/lib/coach-recipes-logic';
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
  const { text, radius } = useTheme();
  const food = useFood();
  const { id } = useLocalSearchParams<{ id: string }>();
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
        <Button title="Back to recipes" onPress={() => (router.canGoBack() ? router.back() : router.replace('/coach-meals'))} />
      </Screen>
    );
  }

  const ingredients = recipeLines(meal.ingredients);
  const steps = recipeSteps(meal.howTo);
  const back = <BackButton testID="coach-meal-back" accessibilityLabel="Back to recipes" fallback="/coach-meals" style={[styles.back, { top: insets.top + space[2] }]} />;

  return (
    <Screen
      bleedTop
      footer={
        <Button title="Log this meal" testID="coach-meal-log" onPress={() => router.push({ pathname: '/food/meal', params: { coachMealId: meal.id } })} />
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
        <View style={[styles.tiles, { gap: space[2] }]}>
          {recipeMacroTiles(meal.macros).map((t) => (
            // One element per tile ("450 kcal"), so VoiceOver reads the number with its unit.
            <View
              key={t.key}
              accessible
              accessibilityLabel={`${t.value} ${t.unit}`}
              style={[styles.tile, { borderRadius: radius.input, paddingVertical: space[2] }]}
              testID={`coach-meal-${t.key}`}
            >
              <Text style={styles.tileNumber}>{t.value}</Text>
              <Text style={text('caption')}>{t.unit}</Text>
            </View>
          ))}
        </View>
      </View>

      {ingredients.length > 0 ? (
        <View testID="coach-meal-ingredients">
          <Text style={[text('sectionHeading'), styles.heading]} accessibilityRole="header">
            Ingredients
          </Text>
          {ingredients.map((line, i) => (
            <Fragment key={`${i}-${line}`}>
              {i > 0 ? <View style={styles.divider} /> : null}
              <Text style={[text('body'), styles.row]}>{line}</Text>
            </Fragment>
          ))}
        </View>
      ) : null}

      {steps.length > 0 ? (
        <View style={{ gap: space[3] }} testID="coach-meal-steps">
          <Text style={text('sectionHeading')} accessibilityRole="header">
            How to make it
          </Text>
          {steps.map((step, i) => (
            <View key={`${i}-${step}`} style={[styles.step, { gap: space[3] }]} accessible accessibilityLabel={`Step ${i + 1}. ${step}`}>
              <View style={[styles.stepNumber, { borderRadius: radius.pill }]}>
                <Text style={[text('caption'), styles.stepNumberText]}>{i + 1}</Text>
              </View>
              <Text style={[text('body'), styles.flex]}>{step}</Text>
            </View>
          ))}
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
  tile: { flex: 1, alignItems: 'center', backgroundColor: palette.fill },
  // Numbers in Bricolage 18/800 (FD2); the serif is only for the name.
  tileNumber: { ...foodText.heading },
  heading: { paddingBottom: space[1] },
  row: { paddingVertical: space[2.5] },
  divider: { height: 1, backgroundColor: palette.divider },
  step: { flexDirection: 'row', alignItems: 'flex-start' },
  stepNumber: { width: 24, height: 24, marginTop: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.fill },
  stepNumberText: { color: palette.text, fontVariant: ['tabular-nums'] },
  flex: { flex: 1 },
});
