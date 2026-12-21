import { useRouter } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { elevatedFill, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { ListTicksIcon } from './icons';
import { dynamicColor } from '@/theme/dynamic-color';

/** Where the Shopping list (screen 6) lives. */
export const SHOPPING_LIST_ROUTE = '/meal-plan/shopping';

/**
 * The way into the Shopping list (MJ, 20 Dec, Q2): a small round list button at the top right of My meal plan, beside
 * the title. Same round as the back button (44 pt; white with a hairline in the refresh).
 */
export function ShoppingListButton({ testID = 'meal-plan-shopping' }: { testID?: string } = {}) {
  const router = useRouter();
  const { restyled, lift } = useTheme();
  return (
    <Pressable
      onPress={() => router.push(SHOPPING_LIST_ROUTE)}
      accessibilityRole="button"
      accessibilityLabel="Shopping list"
      hitSlop={4}
      testID={testID}
      style={({ pressed }) => [lift('outline'), styles.round, restyled && styles.white, pressed && styles.pressed]}
    >
      <ListTicksIcon />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  round: { width: tapTarget.min, height: tapTarget.min, borderRadius: tapTarget.min / 2, backgroundColor: palette.surface, borderWidth: 1, borderColor: dynamicColor('#E5E6E4', '#3E3E3F'), boxShadow: '0px 1px 3px rgba(0, 0, 0, 0.08)', alignItems: 'center', justifyContent: 'center' },
  white: { backgroundColor: elevatedFill },
  pressed: { opacity: pressedOpacity },
});
