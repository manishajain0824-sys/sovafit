import { Fragment } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { groupNumber, type MealGroup } from '@caltracker/shared';
import { tapTarget } from '@caltracker/design-tokens';
import type { ShownMeal } from '@/lib/food-logic';
import { mealKcalPill, palette, pressedOpacity, radius, space, tileFill } from '@/theme/theme';
import { painterCardStyle } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { MealTypeIcon, PlusMark } from './meal-type-icon';

/** One tappable line under a meal type per logged entry (a type can hold several), so each can be opened, edited or deleted. */
export type MealEntry = { id: string; label: string; calories: number | null; status: 'failed' | 'sending' | null; meal: ShownMeal };

/** "Banana, raw ×2, Oats + 1 more": a meal's foods on one line (the same food twice shows once with ×2). */
export function foodNamesLine(all: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const n of all) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  const names = [...counts].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n));
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} + ${names.length - 3} more` : names.join(', ');
}

export function mealEntries(meals: readonly ShownMeal[]): MealEntry[] {
  return meals.map((m) => ({
    id: m.id,
    // The meal's own name, else the foods in it; only a meal with neither says "Meal" (the type is already above).
    label: m.name?.trim() || foodNamesLine(m.foodNames ?? []) || 'Meal',
    calories: m.macros.calories,
    status: m.pending === 'failed' ? 'failed' : m.pending === 'sending' ? 'sending' : null,
    meal: m,
  }));
}

/**
 * The day's meals as one card with a row each (Breakfast, Lunch, Dinner, Snack): the meal's icon on a beige tile, its name and a
 * its kcal and a 44pt + that adds food to it, then one tappable line per logged entry (which opens that meal). Photos are left
 * off the rows on purpose (approved Food mockup); a failed or saving entry still says so on its own line.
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
  const entries = mealEntries(meals);
  // A type's kcal sits once in its header; each entry repeats its own only when there is more than one.
  const showEntryKcal = entries.length > 1;
  return (
    <View style={styles.row} testID={`food-group-${key}`}>
      <View style={styles.head}>
        <View style={styles.tile}>
          <MealTypeIcon type={type} size={22} />
        </View>
        <View style={styles.text}>
          <View style={styles.titleRow}>
            <Text style={[font(700, 15), styles.titleText]} accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {type}
            </Text>
            {planChip ? (
              <View style={styles.planChip} testID={`food-group-${key}-plan-chip`}>
                <Text style={[font(800, 11), foodText.muted]}>{planChip}</Text>
              </View>
            ) : null}
          </View>
          {entries.length === 0 ? (
            <Text style={[font(500, 13), foodText.muted]} testID={`food-group-${key}-empty`}>
              Nothing logged yet
            </Text>
          ) : null}
        </View>
        <Text style={[font(800, 15), styles.kcal]} testID={`food-group-${key}-kcal`} maxFontSizeMultiplier={1.3}>
          {groupNumber(calories)} <Text style={[font(700, 12), foodText.muted]}>kcal</Text>
        </Text>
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
      {entries.map((e) => (
        <Pressable
          key={e.id}
          onPress={() => onOpen(e.meal)}
          accessibilityRole="button"
          accessibilityLabel={`${e.label}${e.calories === null ? '' : `, ${groupNumber(e.calories)} kilocalories`}${e.status === 'failed' ? ", didn't save" : e.status === 'sending' ? ', saving' : ''}`}
          accessibilityHint="Open this meal"
          testID={`meal-${e.id}`}
          style={({ pressed }) => [styles.entry, pressed && { opacity: pressedOpacity }]}
        >
          <View style={styles.text}>
            <Text style={[font(500, 13), foodText.muted]}>
              {e.label}
            </Text>
            {e.status ? (
              <Text style={[font(700, 12), e.status === 'failed' ? styles.failed : foodText.muted]} testID={`meal-status-${e.id}`}>
                {e.status === 'failed' ? "Didn't save" : 'Saving…'}
              </Text>
            ) : null}
          </View>
          {showEntryKcal ? (
            <Text style={[font(700, 13), foodText.muted]} maxFontSizeMultiplier={1.3}>
              {e.calories === null ? "–" : `${groupNumber(e.calories)} kcal`}
            </Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: space[1], paddingHorizontal: space[2], backgroundColor: tileFill },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: palette.line, marginHorizontal: space[2] },
  row: { paddingVertical: space[1] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 52 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: tapTarget.min, paddingVertical: space[1], paddingLeft: 40 + space[2], paddingRight: tapTarget.min + space[2] },
  tile: { width: 40, height: 40, borderRadius: radius.input, alignItems: 'center', justifyContent: 'center', backgroundColor: mealKcalPill },
  text: { flex: 1, gap: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  titleText: { flexShrink: 1 },
  planChip: { paddingHorizontal: space[2], minHeight: 22, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: palette.fill },
  kcal: { textAlign: 'right' },
  failed: { color: palette.error },
  plus: { width: tapTarget.min, height: tapTarget.min, borderRadius: tapTarget.min / 2, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
});
