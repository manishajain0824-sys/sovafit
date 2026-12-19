import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { newSharesLine } from '@/lib/recipes-logic';
import { useNewRecipeCount } from '@/lib/use-new-recipes';
import { pressedOpacity, radius, space } from '@/theme/theme';
import { painterCardStyle } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { ChefHatIcon, ChevronIcon } from './icons';

/** Food tab: a slim row into Recipes (from your coach, mine, favourites), with the bell's line when new ones arrived. */
export function RecipesLink() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const fresh = useNewRecipeCount();
  return (
    <Pressable
      onPress={() => router.push('/recipes')}
      accessibilityRole="button"
      accessibilityLabel={fresh > 0 ? `Recipes. ${newSharesLine(fresh)}` : 'Recipes'}
      testID="food-recipes-link"
      style={({ pressed }) => [painterCardStyle('tile', scheme), styles.row, pressed && { opacity: pressedOpacity }]}
    >
      <View style={[styles.tile, { backgroundColor: colors.track }]}>
        <ChefHatIcon size={24} color={colors.accentText} />
      </View>
      <View style={styles.flex}>
        <Text style={[font(800, 16), { color: colors.text }]} maxFontSizeMultiplier={1.3}>
          Recipes
        </Text>
        <Text style={[font(700, 13), { color: colors.text2 }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {fresh > 0 ? newSharesLine(fresh) : 'From your coach, yours and your favourites'}
        </Text>
      </View>
      <ChevronIcon color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 64, paddingHorizontal: space[3], paddingVertical: space[2] },
  tile: { width: 40, height: 40, borderRadius: radius.input, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
});
