import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Modal } from '@/components/ui/app-modal';
import { DEFAULT_MEALS, type DefaultMeal } from '@caltracker/shared';
import { mealIconTile, palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { MealTypeIcon } from './meal-type-icon';

/**
 * The small card the single "Add to" button opens: Breakfast / Lunch / Dinner / Snack with the time-of-day choice
 * preselected (it is only marked: one tap on a row adds and closes).
 */
export function AddToCard({
  visible,
  suggested,
  disabled,
  onPick,
  onClose,
}: {
  visible: boolean;
  suggested: DefaultMeal;
  disabled?: boolean;
  onPick: (meal: DefaultMeal) => void;
  onClose: () => void;
}) {
  const { lift } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        {/* The scrim is a sibling behind the card (not its parent), so VoiceOver reaches the meal rows. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" testID="add-to-backdrop" />
        <View style={[styles.card, lift()]} accessibilityViewIsModal onAccessibilityEscape={onClose}>
          <Text style={[foodText.heading, styles.title]} accessibilityRole="header">
            Add to
          </Text>
          {DEFAULT_MEALS.map((m) => (
            <Pressable
              key={m}
              onPress={() => onPick(m)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={m}
              accessibilityState={{ selected: m === suggested, disabled: !!disabled }}
              testID={`add-to-${m}`}
              style={({ pressed }) => [styles.row, m === suggested && styles.suggested, (pressed || disabled) && { opacity: pressedOpacity }]}
            >
              {/* Owner, 17 Dec 2026: the meal cards' rule-18 icon tiles replace the emoji. */}
              <View style={styles.tile} accessible={false}>
                <MealTypeIcon type={m} size={22} />
              </View>
              <Text style={[font(700, 17), styles.flex]}>{m}</Text>
            </Pressable>
          ))}
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            testID="add-to-close"
            style={({ pressed }) => [styles.close, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[font(700, 15), foodText.muted]}>Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: palette.scrim, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 340, borderRadius: 20, backgroundColor: palette.card, padding: 12, gap: 4 },
  title: { paddingHorizontal: 8, paddingVertical: 6 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: radius.tile, borderWidth: 1.5, borderColor: 'transparent' },
  suggested: { borderColor: palette.primary, backgroundColor: palette.surface },
  close: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  tile: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: mealIconTile },
  flex: { flex: 1 },
});
