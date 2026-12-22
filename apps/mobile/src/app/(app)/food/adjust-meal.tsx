import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  PORTION_PILLS,
  adjustedRows,
  amountLabel,
  compactMacroLine,
  foodErrorMessage,
  localToday,
  pickedTotal,
  portionLabel,
  recentDayLabel,
  scaleLoggedItem,
  stepPortion,
  suggestedMealForDate,
  type CoreMacros,
  type IsoDate,
  type MealMacros,
} from '@caltracker/shared';
import { font, foodText } from '@/components/food/food-type';
import { FoodChip, FoodGroup } from '@/components/food/food-ui';
import { Button, ErrorText, Screen } from '@/components/ui';
import { BackButton, CloseButton } from '@/components/ui/nav-buttons';
import { getAdjustMeal } from '@/lib/adjust-meal-pick';
import { FoodCallError, addFoodToMeal, fetchMealRefs } from '@/lib/food-items-api';
import { getFoodTarget } from '@/lib/food-target';
import { QuickAddTooMany, quickAddFoods } from '@/lib/quick-add';
import { useSession } from '@/lib/session';
import { useFood } from '@/lib/use-food';
import { palette, pressedOpacity } from '@/theme/theme';

const asMacros = (m: CoreMacros): MealMacros => ({ calories: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat });

/**
 * A saved meal from Add food › Saved › Logged meals, opened to adjust before logging (MJ, 21 Dec): how much of it (½ 1 1½ 2
 * or the stepper) and a tick per food (untick = left out). "Log to <meal>" logs it once at those amounts and leaves the
 * saved meal as it was; the row's + on Add food still logs it as saved in one tap.
 */
export default function AdjustMealScreen() {
  const router = useRouter();
  const food = useFood();
  const { session, workspace } = useSession();
  const [card] = useState(() => getAdjustMeal());
  const [today] = useState(() => localToday());
  const [target] = useState(() => getFoodTarget() ?? { meal: suggestedMealForDate(new Date()), day: today });
  const [portion, setPortion] = useState(1);
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const adding = useRef(false);
  // One key per food and amount, kept for Try again, so a repeat after a lost reply adds nothing twice (quickAddFoods).
  const keys = useRef<Record<string, string>>({});

  const rows = adjustedRows(card?.items ?? [], on, portion);
  const total = pickedTotal(rows);
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;

  if (!card) {
    return (
      <Screen inSheet header={<View style={styles.header}><Text style={[foodText.title, styles.flex]}>Meal</Text><CloseButton testID="adjust-meal-close" onPress={() => router.back()} /></View>}>
        <Text style={[font(500, 15), foodText.muted]}>This meal is no longer here. Go back and pick it again.</Text>
      </Screen>
    );
  }
  const dayWord = target.day === today ? 'Today' : recentDayLabel(target.day, today).replace(/^./, (c) => c.toUpperCase());
  const n = total.count;
  const rowKey = `saved:${card.mealId}`;

  async function log() {
    if (!me || !workspaceId || adding.current || n === 0) return;
    adding.current = true;
    setBusy(true);
    setError(null);
    const chosen = rows.flatMap((r) => (r.on && r.quantity > 0 ? [{ versionId: r.item.versionId, servingLabel: r.item.servingLabel, quantity: r.quantity }] : []));
    try {
      const deps = { workspaceId, mealRefs: (d: IsoDate) => fetchMealRefs(me, workspaceId, d), add: addFoodToMeal, isTransient: (e: unknown) => e instanceof FoodCallError && e.offline, newKey: randomUUID };
      const mealId = await quickAddFoods(deps, target, rowKey, chosen, keys.current);
      if (mealId === null) return;
      await food?.loadDay(target.day);
      router.dismissAll();
      router.push({ pathname: '/food/meal', params: { id: mealId, day: target.day } });
    } catch (e) {
      setError(e instanceof QuickAddTooMany ? e.message : foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.offline));
    } finally {
      adding.current = false;
      setBusy(false);
    }
  }

  return (
    <Screen
      inSheet
      header={
        <View style={styles.header}>
          <BackButton testID="adjust-meal-back" />
          <Text style={[foodText.title, styles.flex]} accessibilityRole="header" numberOfLines={2} maxFontSizeMultiplier={1.3}>{card.name}</Text>
          <CloseButton testID="adjust-meal-close" onPress={() => router.dismissAll()} />
        </View>
      }
      footer={
        <View style={styles.footer}>
          <Text style={[font(500, 13), foodText.muted, styles.center]} maxFontSizeMultiplier={1.3}>{`Adding to ${target.meal} · ${dayWord}. The saved meal stays as it is.`}</Text>
          <Button title={busy ? 'Logging…' : `Log to ${target.meal}`} onPress={() => void log()} disabled={busy || n === 0} testID="adjust-meal-log" />
        </View>
      }
    >
      <Text style={[foodText.overline]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>How much did you have?</Text>
      <View style={styles.pills}>
        {PORTION_PILLS.map((p) => (
          <FoodChip key={p} label={portionLabel(p)} selected={portion === p} onPress={() => setPortion(p)} testID={`adjust-meal-portion-${p}`} accessibilityLabel={`${portionLabel(p)} portion`} />
        ))}
      </View>
      <View style={styles.stepper}>
        <Pressable onPress={() => setPortion((p) => stepPortion(p, -1))} accessibilityRole="button" accessibilityLabel="Less" testID="adjust-meal-less" style={({ pressed }) => [styles.step, pressed && { opacity: pressedOpacity }]}>
          <Text style={font(800, 22)} maxFontSizeMultiplier={1.3}>−</Text>
        </Pressable>
        <Text style={[font(800, 20), styles.numbers, styles.stepValue]} testID="adjust-meal-portion" accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3}>{String(portion)}</Text>
        <Pressable onPress={() => setPortion((p) => stepPortion(p, 1))} accessibilityRole="button" accessibilityLabel="More" testID="adjust-meal-more" style={({ pressed }) => [styles.step, pressed && { opacity: pressedOpacity }]}>
          <Text style={font(800, 22)} maxFontSizeMultiplier={1.3}>+</Text>
        </Pressable>
      </View>

      {error ? (
        <ErrorText testID="adjust-meal-error" code="food_add_failed">
          {error}
        </ErrorText>
      ) : null}

      <Text style={[foodText.overline]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>Foods</Text>
      <FoodGroup testID="adjust-meal-list">
        {rows.map(({ item, on: ticked, quantity }) => (
          <Pressable
            key={item.id}
            onPress={() => setOn((o) => ({ ...o, [item.id]: !ticked }))}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: ticked }}
            accessibilityLabel={item.name}
            testID={`adjust-meal-tick-${item.foodId}`}
            style={({ pressed }) => [styles.row, pressed && { opacity: pressedOpacity }]}
          >
            <View style={[styles.box, ticked && styles.boxOn]}>
              {ticked ? (
                <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={palette.onPrimary} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="M5 12.5l4.5 4.5L19 7.5" />
                </Svg>
              ) : null}
            </View>
            <View style={styles.flex}>
              <Text style={[font(700, 16), !ticked && foodText.muted]} numberOfLines={2} maxFontSizeMultiplier={1.3}>{item.name}</Text>
              <Text style={[font(500, 13), foodText.muted, styles.numbers]} numberOfLines={2} maxFontSizeMultiplier={1.3}>
                {ticked ? [amountLabel({ servingLabel: item.servingLabel, quantity }), compactMacroLine(asMacros(scaleLoggedItem(item, quantity)))].join(' · ') : 'Left out'}
              </Text>
            </View>
          </Pressable>
        ))}
      </FoodGroup>

      <View style={styles.totalRow} accessibilityLiveRegion="polite">
        <View style={styles.flex}>
          <Text style={font(700, 16)} maxFontSizeMultiplier={1.3}>Total</Text>
          <Text style={[font(500, 13), foodText.muted, styles.numbers]} maxFontSizeMultiplier={1.3}>{`P ${Math.round(total.protein)} · C ${Math.round(total.carbs)} · F ${Math.round(total.fat)}`}</Text>
        </View>
        <Text style={[font(800, 16), styles.numbers]} testID="adjust-meal-total" maxFontSizeMultiplier={1.3}>{`${Math.round(total.kcal)} kcal`}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  footer: { gap: 10 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16, marginBottom: 12 },
  step: { width: 48, height: 48, borderRadius: 24, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 48, textAlign: 'center' },
  numbers: { fontVariant: ['lining-nums', 'tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 12, paddingVertical: 8 },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: palette.primary, borderColor: palette.primary },
  totalRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingHorizontal: 12 },
});
