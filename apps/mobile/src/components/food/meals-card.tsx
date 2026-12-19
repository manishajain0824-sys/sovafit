import { Fragment } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { groupNumber, mealTitle, type MealGroup } from '@caltracker/shared';
import { tapTarget } from '@caltracker/design-tokens';
import type { ShownMeal } from '@/lib/food-logic';
import { mealKcalPill, palette, pressedOpacity, radius, space, tileFill } from '@/theme/theme';
import { painterCardStyle } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { MealTypeIcon, PlusMark } from './meal-type-icon';

/** Foods listed under a meal's name; more show as "+N more". */
export const MEAL_FOODS_SHOWN = 2;

/** The short line under a meal's name: what was logged, e.g. ["Oats with milk", "+2 more"]. */
export function mealFoodLines(titles: string[]): string[] {
  if (titles.length <= MEAL_FOODS_SHOWN) return titles;
  return [...titles.slice(0, MEAL_FOODS_SHOWN - 1), `+${titles.length - (MEAL_FOODS_SHOWN - 1)} more`];
}

/**
 * The day's meals as one card with a row each (Breakfast, Lunch, Dinner, Snack): the meal's icon on a beige tile, its name and a
 * short list of what was logged, its kcal, and a 44pt + that adds food to it. A row with food opens that meal.
 */
export function MealsCard({
  groups,
  onOpen,
  onAdd,
  planChips,
}: {
  groups: MealGroup<ShownMeal>[];
  onOpen: (meal: ShownMeal) => void;
  onAdd: (type: MealGroup<ShownMeal>['type']) => void;
  /** N4: how each meal compares with the plan, by meal type. */
  planChips?: Record<string, string | null | undefined>;
}) {
  const { scheme } = useTheme();
  return (
    <View style={[painterCardStyle('tile', scheme), styles.card]} testID="food-meals-card">
      {groups.map((g, i) => (
        <Fragment key={g.type}>
          {i > 0 ? <View style={styles.divider} /> : null}
          <MealRow group={g} onOpen={onOpen} onAdd={() => onAdd(g.type)} planChip={planChips?.[g.type] ?? null} />
        </Fragment>
      ))}
    </View>
  );
}

function MealRow({ group, onOpen, onAdd, planChip }: { group: MealGroup<ShownMeal>; onOpen: (meal: ShownMeal) => void; onAdd: () => void; planChip: string | null }) {
  const { type, meals, calories } = group;
  const key = type.toLowerCase();
  const first = meals[0];
  const titles = meals.map((m) => mealTitle(m));
  const lines = mealFoodLines(titles);
  const failed = meals.some((m) => m.pending === 'failed');
  const sending = !failed && meals.some((m) => m.pending === 'sending');
  return (
    <View style={styles.row} testID={`food-group-${key}`}>
      <Pressable
        onPress={() => first && onOpen(first)}
        disabled={!first}
        accessibilityRole={first ? 'button' : 'text'}
        accessibilityLabel={`${type}, ${groupNumber(calories)} kilocalories${titles.length ? `, ${titles.join(', ')}` : ', nothing logged yet'}${failed ? ", didn't save" : sending ? ', saving' : ''}`}
        accessibilityHint={first ? 'Open this meal' : undefined}
        testID={first ? `meal-${first.id}` : `food-group-${key}-open`}
        style={({ pressed }) => [styles.open, pressed && { opacity: pressedOpacity }]}
      >
        <View style={styles.tile}>
          <MealTypeIcon type={type} size={22} />
        </View>
        <View style={styles.text}>
          <View style={styles.titleRow}>
            <Text style={[font(700, 15), styles.titleText]} accessibilityRole="header" numberOfLines={1}>
              {type}
            </Text>
            {planChip ? (
              <View style={styles.planChip} testID={`food-group-${key}-plan-chip`}>
                <Text style={[font(800, 11), foodText.muted]}>{planChip}</Text>
              </View>
            ) : null}
          </View>
          {lines.length === 0 ? (
            <Text style={[font(500, 13), foodText.muted]} testID={`food-group-${key}-empty`}>
              Nothing logged yet
            </Text>
          ) : (
            lines.map((l) => (
              <Text key={l} style={[font(500, 13), foodText.muted]} numberOfLines={1}>
                {l}
              </Text>
            ))
          )}
          {failed || sending ? (
            <Text style={[font(700, 12), failed ? styles.failed : foodText.muted]} testID="meal-status">
              {failed ? "Didn't save" : 'Saving…'}
            </Text>
          ) : null}
        </View>
        <Text style={[font(800, 15), styles.kcal]} testID={`food-group-${key}-kcal`} maxFontSizeMultiplier={1.3}>
          {groupNumber(calories)} <Text style={[font(700, 12), foodText.muted]}>kcal</Text>
        </Text>
      </Pressable>
      <Pressable
        onPress={onAdd}
        accessibilityRole="button"
        accessibilityLabel={`Add food to ${type}`}
        testID={`food-add-${key}`}
        ph-label="log_add_meal"
        style={({ pressed }) => [styles.plus, pressed && { opacity: pressedOpacity }]}
      >
        <PlusMark size={18} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: space[1], paddingHorizontal: space[2], backgroundColor: tileFill },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: palette.line, marginHorizontal: space[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 64, paddingVertical: space[1] },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: tapTarget.min },
  tile: { width: 40, height: 40, borderRadius: radius.input, alignItems: 'center', justifyContent: 'center', backgroundColor: mealKcalPill },
  text: { flex: 1, gap: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  titleText: { flexShrink: 1 },
  planChip: { paddingHorizontal: space[2], minHeight: 22, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: palette.fill },
  kcal: { textAlign: 'right' },
  failed: { color: palette.error },
  plus: { width: tapTarget.min, height: tapTarget.min, borderRadius: tapTarget.min / 2, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
});
