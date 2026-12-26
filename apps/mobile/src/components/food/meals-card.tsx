import { Fragment, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { groupNumber, type MealGroup } from '@caltracker/shared';
import { nutrientsOfMeals, type ShownMeal } from '@/lib/food-logic';
import { mealIconTile, palette, pressedOpacity, radius, space, tileFill } from '@/theme/theme';
import { painterCardStyle } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { FoodSmallPlusButton } from './food-ui';
import { font, foodText } from './food-type';
import { MealTypeIcon } from './meal-type-icon';
import { MoreNutrients } from './more-nutrients';
import { ThinChevron } from './tab-icons';

/** One line of an open meal: a food's name and its own kcal (null = show nothing here). */
export type EntryLine = { text: string; kcal: number | null };

/** One tappable line under a meal type per logged entry (a type can hold several), so each can be opened, edited or deleted. */
export type MealEntry = { id: string; label: string; lines: EntryLine[]; calories: number | null; status: 'failed' | 'sending' | null; meal: ShownMeal };

/** "Banana, raw ×2, Oats + 1 more": a meal's foods on one line (the same food twice shows once with ×2). */
export function foodNamesLine(all: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const n of all) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  const names = [...counts].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n));
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} + ${names.length - 3} more` : names.join(', ');
}

/** An open meal's lines: its own name, else one line per food (same food twice = "Name ×2"), never a comma-joined paragraph. */
export function foodLines(all: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const n of all) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n));
}

/** The closed row's second line (board C1): the meal's own name, or the first name and "+ N more". */
export function mealSummary(entries: readonly { label: string }[]): string {
  const first = entries[0];
  if (!first) return 'Nothing logged yet';
  return entries.length > 1 ? `${first.label} + ${entries.length - 1} more` : first.label;
}

/**
 * An open meal's lines: its own name with the meal's kcal, else one line per food with that food's own kcal.
 * A cached copy without per-food kcal puts the meal's kcal on the first line instead.
 */
export function entryLines(name: string | null | undefined, names: readonly string[], kcals: readonly (number | null)[] | undefined, total: number | null): EntryLine[] {
  if (name?.trim()) return [{ text: name.trim(), kcal: total }];
  const foods = names.map((n, i) => ({ n, k: kcals && kcals.length === names.length ? (kcals[i] ?? null) : null })).filter((f) => f.n);
  if (foods.length === 0) return [{ text: 'Meal', kcal: total }];
  // Same food twice = one line "Name ×2" with the kcal added up.
  const merged = new Map<string, { c: number; k: number | null }>();
  for (const f of foods) {
    const m = merged.get(f.n);
    if (m) merged.set(f.n, { c: m.c + 1, k: m.k === null || f.k === null ? null : m.k + f.k });
    else merged.set(f.n, { c: 1, k: f.k });
  }
  const lines = [...merged].map(([n, m]) => ({ text: m.c > 1 ? `${n} ×${m.c}` : n, kcal: m.k }));
  return lines.some((l) => l.kcal === null) ? lines.map((l, i) => ({ text: l.text, kcal: i === 0 ? total : null })) : lines;
}

export function mealEntries(meals: readonly ShownMeal[]): MealEntry[] {
  return meals.map((m) => ({
    id: m.id,
    // The meal's own name, else the foods in it; only a meal with neither says "Meal" (the type is already above).
    label: m.name?.trim() || foodNamesLine(m.foodNames ?? []) || 'Meal',
    lines: entryLines(m.name, m.foodNames ?? [], m.foodKcals, m.macros.calories),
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
  // One meal open at a time (board C2); tapping the open one closes it.
  const [openType, setOpenType] = useState<string | null>(null);
  return (
    <View style={[painterCardStyle('tile', scheme), styles.card]} testID="food-meals-card">
      {groups.map((g, i) => (
        <Fragment key={g.type}>
          {i > 0 ? <View style={styles.divider} /> : null}
          <MealRow group={g} onOpen={onOpen} onAdd={() => onAdd(g.type)} planChip={planChips?.[g.type] ?? null} expanded={openType === g.type} onToggle={() => setOpenType((cur) => (cur === g.type ? null : g.type))} />
        </Fragment>
      ))}
    </View>
  );
}

export function MealRow({ group, onOpen, onAdd, planChip, expanded, onToggle }: { group: MealGroup<ShownMeal>; onOpen: (meal: ShownMeal) => void; onAdd: () => void; planChip: string | null; expanded: boolean; onToggle: () => void }) {
  const { type, meals, calories } = group;
  const key = type.toLowerCase();
  const entries = mealEntries(meals);
  const hasEntries = entries.length > 0;
  const open = expanded && hasEntries;
  // Board C1/C2: one tight row per meal (tap to open its logged items inline), each item one short line.
  const summary = open ? `${entries.length} ${entries.length === 1 ? 'item' : 'items'}` : mealSummary(entries);
  const failed = entries.some((e) => e.status === 'failed');
  return (
    <View style={styles.row} testID={`food-group-${key}`}>
      <View style={styles.head}>
        <Pressable
          onPress={onToggle}
          disabled={!hasEntries}
          accessibilityRole="button"
          accessibilityLabel={`${type}, ${hasEntries ? summary : 'nothing logged yet'}`}
          accessibilityHint={hasEntries ? (open ? 'Hide what you logged' : 'Show what you logged') : undefined}
          accessibilityState={{ expanded: open }}
          testID={`food-toggle-${key}`}
          style={({ pressed }) => [styles.headMain, pressed && hasEntries && { opacity: pressedOpacity }]}
        >
          <View style={styles.tile}>
            <MealTypeIcon type={type} size={20} />
          </View>
          <View style={styles.text}>
            <View style={styles.titleRow}>
              <Text style={[font(700, 15), styles.titleText]} accessibilityRole="header" maxFontSizeMultiplier={1.3} numberOfLines={1}>
                {type}
              </Text>
              {planChip ? (
                <View style={styles.planChip} testID={`food-group-${key}-plan-chip`}>
                  <Text style={[font(800, 11), foodText.muted]} maxFontSizeMultiplier={1.3}>{planChip}</Text>
                </View>
              ) : null}
            </View>
            <Text style={[font(500, 12), failed ? styles.failed : foodText.muted]} numberOfLines={1} maxFontSizeMultiplier={1.3} testID={hasEntries ? `food-group-${key}-summary` : `food-group-${key}-empty`}>
              {failed && !open ? "Didn't save" : summary}
            </Text>
          </View>
          <Text style={[font(800, 14), styles.kcal]} testID={`food-group-${key}-kcal`} maxFontSizeMultiplier={1.3} numberOfLines={1}>
            {groupNumber(calories)} <Text style={[font(700, 11), foodText.muted]}>kcal</Text>
          </Text>
          {/* A drawn arrow, not the "›" text glyph (a tiny mark in this font). Same 14 pt slot as before, never shrunk. */}
          <View style={styles.chevron} testID={`food-chevron-${key}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {hasEntries ? (
              <View style={open ? styles.chevronOpen : undefined}>
                <ThinChevron size={14} color={palette.text2} />
              </View>
            ) : null}
          </View>
        </Pressable>
        <FoodSmallPlusButton onPress={onAdd} label={`Add food to ${type}`} testID={`food-add-${key}`} ph="log_add_meal" />
      </View>
      {open
        ? entries.map((e) => (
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
                {e.lines.map((line, i) => (
                  <View key={`${i}-${line.text}`} style={styles.line}>
                    <Text style={[font(500, 13), foodText.muted, styles.lineName]} maxFontSizeMultiplier={1.3} numberOfLines={2}>
                      {line.text}
                    </Text>
                    {line.kcal !== null ? (
                      <Text style={[font(700, 13), foodText.muted]} maxFontSizeMultiplier={1.3} numberOfLines={1}>
                        {`${groupNumber(line.kcal)} kcal`}
                      </Text>
                    ) : null}
                  </View>
                ))}
                {e.status ? (
                  <Text style={[font(700, 12), e.status === 'failed' ? styles.failed : foodText.muted]} testID={`meal-status-${e.id}`} maxFontSizeMultiplier={1.3}>
                    {e.status === 'failed' ? "Didn't save" : 'Saving…'}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))
        : null}
      {open ? <MoreNutrients sum={nutrientsOfMeals(meals)} of="foods" testID={`food-nutrients-${key}`} style={styles.nutrients} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: space[2], paddingHorizontal: space[3], backgroundColor: tileFill },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: palette.line },
  row: { paddingVertical: 0 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 44 },
  headMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 44 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  lineName: { flex: 1 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 44, paddingVertical: 0, paddingLeft: 30 + space[2], paddingRight: 28 + space[2] },
  // Under the foods, on the same edges as their lines.
  nutrients: { paddingLeft: 30 + space[2], paddingRight: 28 + space[2], paddingBottom: space[2] },
  tile: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: mealIconTile },
  text: { flex: 1, gap: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  titleText: { flexShrink: 1 },
  planChip: { paddingHorizontal: space[2], minHeight: 20, borderRadius: radius.pill, justifyContent: 'center', backgroundColor: palette.fill },
  kcal: { textAlign: 'right' },
  chevron: { width: 14, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  failed: { color: palette.error },
});
