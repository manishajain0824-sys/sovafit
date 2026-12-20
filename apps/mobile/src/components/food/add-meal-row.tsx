import { Pressable, StyleSheet, Text, View } from 'react-native';

import { addMealRoute, type AddMealKind } from '@/lib/meal-plan-logic';
import { newRecipesLabel } from '@/lib/recipes-logic';
import { useNewRecipeCount } from '@/lib/use-new-recipes';
import { font } from './food-type';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { BarcodeIcon, ChefHatIcon, PencilIcon, SearchIcon } from './icons';

/** Add a meal (nutrition mockup 1, v7): four buttons, each 52 pt tall: an icon with a one-word label (v8). A dot marks new recipes. */
export function AddMealRow({ day, onGo }: { day: string; onGo: (route: ReturnType<typeof addMealRoute>) => void }) {
  const fresh = useNewRecipeCount();
  const buttons: { kind: AddMealKind; label: string; word: string; icon: React.ReactNode; dot?: boolean }[] = [
    { kind: 'search', label: 'Search foods', word: 'Search', icon: <SearchIcon size={22} /> },
    { kind: 'scan', label: 'Scan a barcode', word: 'Scan', icon: <BarcodeIcon size={22} /> },
    { kind: 'manual', label: 'Quick add: type calories and macros', word: 'Quick add', icon: <PencilIcon size={22} /> },
    { kind: 'recipes', label: fresh > 0 ? `Recipes. ${newRecipesLabel(fresh)}` : 'Recipes', word: 'Recipes', icon: <ChefHatIcon size={22} color={palette.ink} />, dot: fresh > 0 },
  ];
  return (
    <View style={styles.row} accessibilityLabel="Add a meal" testID="food-add-row">
      {buttons.map((b) => (
        <Pressable
          key={b.kind}
          onPress={() => onGo(addMealRoute(b.kind, day))}
          accessibilityRole="button"
          accessibilityLabel={b.label}
          testID={`food-add-${b.kind}`}
          style={({ pressed }) => [styles.btn, pressed && { opacity: pressedOpacity }]}
        >
          {b.icon}
          <Text style={[font(700, 12), { color: palette.ink }]} maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{b.word}</Text>
          {b.dot ? (
            <View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no">
              <Text style={[font(800, 11), { color: palette.onPrimary }]} maxFontSizeMultiplier={1.2}>{fresh > 9 ? '9+' : fresh}</Text>
            </View>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  btn: { flex: 1, minHeight: 52, gap: 2, paddingHorizontal: 2, borderRadius: radius.pill, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 2, right: '14%', minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primary },
});
