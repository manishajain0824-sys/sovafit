import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { chipMacroLine, type CoachMeal } from '@caltracker/shared';
import { painterCardStyle, tileBottomLine } from '@/components/ui/painter-style';
import { palette, pressedOpacity } from '@/theme/theme';
import { font } from './food-type';
import { PlateIcon } from './icons';
import { useTheme } from '@/theme/use-theme';

/** One recipe of the coach's grid: photo (or the plain plate-and-fork placeholder), name, "450 kcal · 35 g P". */
export function CoachMealTile({ meal, photoUrl, onPress }: { meal: CoachMeal; photoUrl: string | undefined; onPress: () => void }) {
  const { scheme } = useTheme();
  const bottom = tileBottomLine(scheme);
  const macros = chipMacroLine(meal.macros);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[meal.name, macros].filter(Boolean).join(', ')}
      accessibilityHint="Shows the recipe"
      testID={`coach-meal-${meal.name}`}
      style={({ pressed }) => [styles.tile, painterCardStyle('tile', scheme), { padding: 0, gap: 0 }, pressed && { opacity: pressedOpacity }]}
    >
      <View style={styles.photo}>
        {photoUrl ? (
          <Image source={{ uri: photoUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
        ) : meal.photo ? null : (
          <PlateIcon size={32} />
        )}
      </View>
      <Text style={[font(800, 15), styles.name]}>{meal.name}</Text>
      <Text style={[font(700, 12), styles.macros]}>{macros}</Text>
      <View style={bottom.strip} pointerEvents="none" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1 },
  photo: { height: 110, overflow: 'hidden', backgroundColor: palette.fill, alignItems: 'center', justifyContent: 'center' },
  name: { paddingTop: 10, paddingHorizontal: 10, paddingBottom: 2, lineHeight: 18 },
  macros: { paddingHorizontal: 10, paddingBottom: 10, color: palette.text2 },
});
