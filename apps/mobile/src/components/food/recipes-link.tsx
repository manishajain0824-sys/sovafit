import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { newSharesLine } from '@/lib/recipes-logic';
import { useNewRecipeCount } from '@/lib/use-new-recipes';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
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
      <PlateIcon size={28} />
      <View style={styles.flex}>
        <Text style={font(800, 16)}>Recipes</Text>
        <Text style={[font(500, 13), foodText.muted]}>{fresh > 0 ? newSharesLine(fresh) : 'From your coach, yours and your favourites'}</Text>
      </View>
      <ChevronIcon />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 16, paddingVertical: 12, borderRadius: radius.card, backgroundColor: palette.card },
  flex: { flex: 1 },
});
