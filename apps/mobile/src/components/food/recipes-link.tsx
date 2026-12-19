import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { newSharesLine } from '@/lib/recipes-logic';
import { useNewRecipeCount } from '@/lib/use-new-recipes';
import { palette, pressedOpacity, primaryPressed, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { ChevronIcon, PlateIcon } from './icons';

/** Food tab: the way into Recipes (from your coach, mine, favourites), with the bell's line when new ones arrived. */
export function RecipesLink() {
  const router = useRouter();
  const { lift } = useTheme();
  const fresh = useNewRecipeCount();
  return (
    <Pressable
      onPress={() => router.push('/recipes')}
      accessibilityRole="button"
      accessibilityLabel={fresh > 0 ? `Recipes. ${newSharesLine(fresh)}` : 'Recipes'}
      testID="food-recipes-link"
      style={({ pressed }) => [styles.card, lift(), pressed && { opacity: pressedOpacity }]}
    >
      <View style={styles.tile}>
        <PlateIcon size={30} color={palette.onPrimary} />
      </View>
      <View style={styles.flex}>
        <Text style={[font(800, 20), { color: palette.onPrimary }]} maxFontSizeMultiplier={1.4}>
          Recipes
        </Text>
        <Text style={[font(700, 14), { color: palette.onPrimary }]} maxFontSizeMultiplier={1.4}>{fresh > 0 ? newSharesLine(fresh) : 'From your coach, yours and your favourites'}</Text>
      </View>
      <ChevronIcon color={palette.onPrimary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 84, paddingHorizontal: 18, paddingVertical: 16, borderRadius: radius.card, backgroundColor: palette.primary },
  tile: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: primaryPressed },
  flex: { flex: 1 },
});
