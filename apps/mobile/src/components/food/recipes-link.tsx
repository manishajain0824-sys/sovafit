import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { newSharesLine } from '@/lib/recipes-logic';
import { useNewRecipeCount } from '@/lib/use-new-recipes';
import { pressedOpacity } from '@/theme/theme';
import { heroGlowImage, painterCardStyle, recipesCardFill } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { ChevronIcon, PlateIcon } from './icons';

/** Food tab: the way into Recipes (from your coach, mine, favourites), with the bell's line when new ones arrived. */
export function RecipesLink() {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const fresh = useNewRecipeCount();
  // Copper-filled in Dark (#622); Light keeps the white hero card.
  const fill = recipesCardFill(scheme);
  const ink = fill?.ink ?? colors.text;
  return (
    <Pressable
      onPress={() => router.push('/recipes')}
      accessibilityRole="button"
      accessibilityLabel={fresh > 0 ? `Recipes. ${newSharesLine(fresh)}` : 'Recipes'}
      testID="food-recipes-link"
      style={({ pressed }) => [painterCardStyle('hero', scheme), styles.card, { backgroundImage: heroGlowImage(scheme) }, fill?.card, pressed && { opacity: pressedOpacity }]}
    >
      <View style={[styles.tile, { backgroundColor: fill?.tile ?? colors.track }]}>
        <PlateIcon size={30} color={fill?.ink ?? colors.accentText} />
      </View>
      <View style={styles.flex}>
        <Text style={[font(800, 20), { color: ink }]} maxFontSizeMultiplier={1.4}>
          Recipes
        </Text>
        <Text style={[font(700, 14), { color: fill?.ink ?? colors.text2 }]} maxFontSizeMultiplier={1.4}>{fresh > 0 ? newSharesLine(fresh) : 'From your coach, yours and your favourites'}</Text>
      </View>
      <ChevronIcon color={ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 84, paddingHorizontal: 18, paddingVertical: 16 },
  tile: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
});
