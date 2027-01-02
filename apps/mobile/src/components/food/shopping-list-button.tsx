import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { accentLarge, tapTarget } from '@caltracker/design-tokens';
import { elevatedFill, mealCardShadow, mealTileEdge, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { CartIcon } from './icons';

/** Where the Shopping list (screen 6) lives. */
export const SHOPPING_LIST_ROUTE = '/meal-plan/shopping';

/** The badge's number grows no further than this, so it stays on its button. */
const BADGE_MAX_SCALE = 1.4;

/**
 * The way into the Shopping list: a small round cart button (Luis, 1 Jan 2027) (44 pt; white with a hairline in the refresh). On My meal
 * plan it sits beside the title (MJ, 20 Dec, Q2); on the recipe page it has an accent outline and `count`, the items
 * still to buy, in a badge (Luis, 29 Dec, drawing-v10).
 */
export function ShoppingListButton({ testID = 'meal-plan-shopping', accent = false, count }: { testID?: string; accent?: boolean; count?: number | null } = {}) {
  const router = useRouter();
  const { scheme, restyled, lift } = useTheme();
  return (
    <Pressable
      onPress={() => router.push(SHOPPING_LIST_ROUTE)}
      accessibilityRole="button"
      accessibilityLabel="Shopping list"
      accessibilityValue={count ? { text: String(count) } : undefined}
      hitSlop={4}
      testID={testID}
      style={({ pressed }) => [lift('outline'), styles.round, restyled && styles.white, accent && [styles.accent, { borderColor: accentLarge[scheme].border }], pressed && styles.pressed]}
    >
      <CartIcon size={25} color={accent ? palette.accentText : undefined} />
      {count ? (
        <View style={styles.badge} testID={`${testID}-badge`}>
          <Text style={[font(800, 10.5), styles.count]} maxFontSizeMultiplier={BADGE_MAX_SCALE}>
            {count}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  round: { width: tapTarget.min, height: tapTarget.min, borderRadius: tapTarget.min / 2, backgroundColor: palette.surface, borderWidth: 1, borderColor: mealTileEdge, boxShadow: mealCardShadow, alignItems: 'center', justifyContent: 'center' },
  white: { backgroundColor: elevatedFill },
  accent: { borderWidth: 1.5 },
  pressed: { opacity: pressedOpacity },
  // No fixed size: it grows with its (capped) number. It sits over the button's top right corner, as drawn.
  badge: { position: 'absolute', top: -5, right: -5, minWidth: 19, minHeight: 19, paddingHorizontal: 5, borderRadius: 999, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  count: { color: palette.onPrimary, fontVariant: ['lining-nums', 'tabular-nums'] },
});
