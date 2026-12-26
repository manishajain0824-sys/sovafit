import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  amountText,
  compactMacroLine,
  foodErrorMessage,
  localToday,
  gramsPerServingOf,
  parseFoodAmount,
  pickedTotal,
  recentDayLabel,
  scaleLoggedItem,
  servingDisplay,
  suggestedMealForDate,
  type CoreMacros,
  type IsoDate,
  type MealMacros,
} from '@caltracker/shared';
import { FoodInput } from '@/components/food/food-input';
import { font, foodText } from '@/components/food/food-type';
import { FoodGroup } from '@/components/food/food-ui';
import { Button, ErrorText, Screen } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { tapHaptic } from '@/lib/log-notifications';
import { FoodCallError, addFoodToMeal, fetchMealRefs, isRefused, versionsToLog } from '@/lib/food-items-api';
import { getFoodTarget } from '@/lib/food-target';
import { getPickedMeal, getPickedSources } from '@/lib/logged-meal-pick';
import { numericInputProps } from '@/lib/numeric-keyboard';
import { QuickAddTooMany, mealAddKeys, quickAddFoods, unsureAdds, unsureIds } from '@/lib/quick-add';
import { useSession } from '@/lib/session';
import { useFood } from '@/lib/use-food';
import { inputFill, palette, pressedOpacity } from '@/theme/theme';

const asMacros = (m: CoreMacros): MealMacros => ({ calories: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat });
/** The unit beside the amount box: "g", "medium", or "× 100 g" for a counted serving. */
const unitText = (label: string) => {
  const u = servingDisplay(label).trim();
  return /^\d/.test(u) ? `× ${u}` : u;
};

/**
 * A meal from Add food › Recent › Meals you logged: every food ticked at the amount logged then. Untick what you did not
 * have, change an amount, and "Add N foods to <meal>" adds them in one call to the meal and day chosen on Add food.
 */
export default function LoggedMealScreen() {
  const router = useRouter();
  const food = useFood();
  const { session, workspace } = useSession();
  const [card] = useState(() => getPickedMeal());
  const [sources] = useState(() => getPickedSources());
  const [today] = useState(() => localToday());
  const [target] = useState(() => getFoodTarget() ?? { meal: suggestedMealForDate(new Date()), day: today });
  const items = useMemo(() => card?.items ?? [], [card]);
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(items.map((i) => [i.id, true])));
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, amountText(i.quantity)])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const adding = useRef(false);

  const rows = items.map((item) => ({ item, on: on[item.id] ?? false, quantity: parseFoodAmount(text[item.id] ?? '', gramsPerServingOf(item.servingLabel)) }));
  const total = pickedTotal(rows);
  const me = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;

  if (!card) {
    return (
      <Screen inSheet header={<View style={styles.header}><Text style={[foodText.title, styles.flex]}>Meal</Text><CloseButton testID="logged-meal-close" onPress={() => router.back()} /></View>}>
        <Text style={[font(500, 15), foodText.muted]}>This meal is no longer here. Go back and pick it again.</Text>
      </Screen>
    );
  }
  const dayWord = target.day === today ? 'Today' : recentDayLabel(target.day, today).replace(/^./, (c) => c.toUpperCase());
  const n = total.count;

  async function add() {
    if (!me || !workspaceId || adding.current || n === 0) return;
    adding.current = true;
    setBusy(true);
    setError(null);
    // Each food at a version with the numbers shown here (versionsToLog), so they are the numbers added.
    const chosen = rows.flatMap((r) => (r.on && r.quantity !== null && r.quantity > 0 ? [{ versionId: r.item.versionId, servingLabel: r.item.servingLabel, quantity: r.quantity }] : []));
    try {
      const deps = { workspaceId, mealRefs: (d: IsoDate) => fetchMealRefs(me, workspaceId, d), add: addFoodToMeal, isTransient: (e: unknown) => e instanceof FoodCallError && e.offline, isRefused, newKey: randomUUID, versionsToLog, unsure: { notes: unsureAdds, ids: unsureIds(workspaceId, target, sources) } };
      // The keys are shared with the serving box, so foods sent there with a lost reply are not added again from here.
      const mealId = await quickAddFoods(deps, target, sources, chosen, mealAddKeys);
      if (mealId === null) return;
      tapHaptic();
      await food?.loadDay(target.day);
      // Back to Food, then the meal they went to (as adding one food does).
      router.dismissAll();
      router.push({ pathname: '/food/meal', params: { id: mealId, day: target.day } });
    } catch (e) {
      setError(e instanceof QuickAddTooMany ? e.message : foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal));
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
          <View style={styles.flex}>
            <Text style={foodText.title} accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {`${card.slot} · ${recentDayLabel(card.eatenOn, today)}`}
            </Text>
            <Text style={[font(500, 14), foodText.muted]}>{`Logged ${card.kcal} kcal · tick what you had`}</Text>
          </View>
          <CloseButton testID="logged-meal-close" onPress={() => router.back()} />
        </View>
      }
      footer={
        <View style={styles.footer}>
          <View style={styles.totalRow} accessibilityLiveRegion="polite">
            <Text style={[font(500, 14), foodText.muted, styles.flex]}>{`Adding to ${target.meal} · ${dayWord}`}</Text>
            <Text style={[font(800, 16), styles.numbers]} testID="logged-meal-total">{`${Math.round(total.kcal)} kcal`}</Text>
          </View>
          <Button title={busy ? 'Adding…' : `Add ${n} food${n === 1 ? '' : 's'} to ${target.meal}`} onPress={() => void add()} disabled={busy || n === 0} testID="logged-meal-add" />
        </View>
      }
    >
      {error ? (
        <ErrorText testID="logged-meal-error" code="food_add_failed">
          {error}
        </ErrorText>
      ) : null}
      <FoodGroup testID="logged-meal-list">
        {rows.map(({ item, on: ticked, quantity }) => {
          const macros = quantity !== null ? compactMacroLine(asMacros(scaleLoggedItem(item, quantity))) : 'Type an amount';
          const unit = unitText(item.servingLabel);
          return (
            <View key={item.id} style={styles.row}>
              <Pressable
                onPress={() => setOn((o) => ({ ...o, [item.id]: !ticked }))}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: ticked }}
                accessibilityLabel={item.name}
                testID={`logged-meal-tick-${item.foodId}`}
                style={({ pressed }) => [styles.tickArea, pressed && { opacity: pressedOpacity }]}
              >
                <View style={[styles.box, ticked && styles.boxOn]}>
                  {ticked ? (
                    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={palette.onPrimary} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                      <Path d="M5 12.5l4.5 4.5L19 7.5" />
                    </Svg>
                  ) : null}
                </View>
                <View style={styles.flex}>
                  <Text style={[font(700, 16), !ticked && foodText.muted]} numberOfLines={2}>{item.name}</Text>
                  <Text style={[font(500, 13), foodText.muted, styles.numbers]} numberOfLines={1}>{macros}</Text>
                </View>
              </Pressable>
              <View style={styles.amount}>
                <FoodInput
                  testID={`logged-meal-amount-${item.foodId}`}
                  accessibilityLabel={`Amount of ${item.name} in ${unit}`}
                  value={text[item.id] ?? ''}
                  onChangeText={(v) => setText((t) => ({ ...t, [item.id]: v }))}
                  {...numericInputProps('decimal', Platform.OS === 'ios' && Platform.isPad)}
                  editable={ticked}
                  style={[font(800, 16), styles.amountInput, !ticked && { opacity: pressedOpacity }]}
                />
                <Text style={[font(700, 14), foodText.muted, styles.unit]} numberOfLines={1}>{unit}</Text>
              </View>
            </View>
          );
        })}
      </FoodGroup>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  footer: { gap: 10 },
  totalRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  numbers: { fontVariant: ['lining-nums', 'tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 64, paddingLeft: 12, paddingRight: 12 },
  tickArea: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: palette.primary, borderColor: palette.primary },
  amount: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  amountInput: { minWidth: 64, minHeight: 44, borderRadius: 12, borderWidth: 1.5, borderColor: palette.line, backgroundColor: inputFill, paddingHorizontal: 8, textAlign: 'right' },
  unit: { maxWidth: 76 },
});
