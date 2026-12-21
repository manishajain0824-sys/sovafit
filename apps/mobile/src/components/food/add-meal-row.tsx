import { Pressable, StyleSheet, Text, View } from 'react-native';

import { addMealRoute, type AddMealKind } from '@/lib/meal-plan-logic';
import { newRecipesLabel } from '@/lib/recipes-logic';
import { useNewRecipeCount } from '@/lib/use-new-recipes';
import { Divider } from '@/components/ui/divider';
import { font } from './food-type';
import { palette, pressedOpacity, tileFill } from '@/theme/theme';
import { BookIcon, GlassIcon, KeysIcon, ScanCodeIcon } from './tab-icons';

/**
 * Add a meal (nutrition mockup v17, screen 1): four 52 pt buttons along the bottom of the kcal card, under a thin
 * line: an icon over one word. Each has a spoken label; Recipes carries a number badge for new recipes from the coach.
 */
export function AddMealRow({ day, onGo }: { day: string; onGo: (route: ReturnType<typeof addMealRoute>) => void }) {
  const fresh = useNewRecipeCount();
  const buttons: { kind: AddMealKind; label: string; word: string; icon: React.ReactNode; badge?: boolean }[] = [
    { kind: 'search', label: 'Search foods and meals', word: 'Search', icon: <GlassIcon /> },
    { kind: 'scan', label: 'Scan a barcode', word: 'Scan', icon: <ScanCodeIcon /> },
    { kind: 'manual', label: 'Quick add: type calories and macros', word: 'Quick add', icon: <KeysIcon /> },
    { kind: 'recipes', label: fresh > 0 ? `Recipes, ${newRecipesLabel(fresh)}` : 'Recipes', word: 'Recipes', icon: <BookIcon />, badge: fresh > 0 },
  ];
  return (
    <View style={styles.row} accessibilityLabel="Add a meal" testID="food-add-row">
      <Divider edge="top" thickness={StyleSheet.hairlineWidth} />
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
          <Text style={font(800, 12)} maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {b.word}
          </Text>
          {b.badge ? (
            <View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no" testID="food-add-recipes-badge">
              <Text style={[font(800, 12), { color: palette.onPrimary }]} maxFontSizeMultiplier={1.2}>
                {fresh > 9 ? '9+' : fresh}
              </Text>
            </View>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, paddingTop: 10 },
  btn: { flex: 1, minHeight: 52, gap: 1, paddingHorizontal: 2, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, backgroundColor: tileFill, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -7, right: -4, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, borderWidth: 2, borderColor: tileFill, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primary },
});
