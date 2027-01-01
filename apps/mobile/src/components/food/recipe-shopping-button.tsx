import { Pressable, StyleSheet, Text } from 'react-native';
import { status } from '@caltracker/design-tokens';
import { recipePageLook } from '@/components/ui/painter-recipe';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { CartIcon } from './icons';
import { CheckIcon } from './plan-parts';

/**
 * The recipe page's full-width shopping button (drawing-v10, 29 Dec 2026): "Add to shopping list", or "On your list"
 * with a green tick while the list holds the recipe at the servings to prepare. "Add to meal prep" joins it later.
 */
export function RecipeShoppingButton({ onList, disabled, onPress }: { onList: boolean; disabled: boolean; onPress: () => void }) {
  const { scheme } = useTheme();
  const look = recipePageLook(scheme);
  return (
    <Pressable
      testID="recipe-shopping-add"
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, onList ? look.listActionDone : look.listAction, (pressed || disabled) && { opacity: pressedOpacity }]}
    >
      {onList ? <CheckIcon size={20} color={status[scheme].done.fg} /> : <CartIcon color={palette.accentText} />}
      <Text style={[font(800, 13), styles.words]}>{onList ? 'On your list' : 'Add to shopping list'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Icon and words start 14 in, as drawn. No fixed height: the words wrap at large text.
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 9, paddingLeft: 14, paddingRight: 8, paddingVertical: 8 },
  words: { flexShrink: 1 },
});
