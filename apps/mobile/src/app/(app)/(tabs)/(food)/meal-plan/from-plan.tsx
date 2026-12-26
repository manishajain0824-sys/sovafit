import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MEAL_TYPES, localToday, shortDayLabel } from '@caltracker/shared';
import { font, foodText } from '@/components/food/food-type';
import { Screen, Toast } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { whenFor } from '@/lib/food-logic';
import { planMealChoices, type PlanMealChoice } from '@/lib/meal-plan-logic';
import { tapHaptic } from '@/lib/log-notifications';
import { useFood } from '@/lib/use-food';
import { useMealPlan } from '@/lib/use-meal-plan';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * "From my plan" on a free day: pick one of the plan's meals and log it as an ordinary meal (not "as planned": the planned-log
 * function refuses a day with nothing planned). It is saved at that meal's usual time on this day.
 */
export default function FromPlanScreen() {
  const router = useRouter();
  const { lift } = useTheme();
  const params = useLocalSearchParams<{ day?: string }>();
  const today = localToday();
  const day = params.day ?? today;
  const plan = useMealPlan(day);
  const food = useFood();
  const choices = useMemo(() => (plan.data ? planMealChoices(plan.data) : null), [plan.data]);
  const busy = useRef(false);
  const [error, setError] = useState<string | null>(null);

  async function log(c: PlanMealChoice) {
    const type = MEAL_TYPES.find((m) => m === c.slot);
    if (!food || !type || busy.current) return;
    busy.current = true;
    try {
      const at = whenFor(type, day);
      await food.save(null, { day: at.day, minutes: at.minutes, name: c.name, note: '', macros: { calories: c.kcal, protein: c.protein, carbs: c.carbs, fat: c.fat }, coachMealId: null }, { kind: 'none' });
      tapHaptic();
      router.back();
    } catch {
      setError("Couldn't keep that meal on your phone. Free up some space and try again.");
    } finally {
      busy.current = false;
    }
  }

  return (
    <Screen>
      <View style={styles.head}>
        <Text style={[font(800, 22)]} accessibilityRole="header">
          From my plan
        </Text>
        <CloseButton onPress={() => router.back()} />
      </View>
      <Text style={[font(500, 14), foodText.muted]}>Log a meal from your plan on {shortDayLabel(day, today)}. It is saved as an ordinary meal.</Text>
      {choices === null ? <Text style={foodText.muted}>{plan.status === 'loading' ? 'Loading…' : 'Your plan could not load.'}</Text> : null}
      {choices?.length === 0 ? <Text style={foodText.muted}>Your plan has no meals to pick from.</Text> : null}
      {choices?.map((c) => (
        <Pressable
          key={c.id}
          onPress={() => void log(c)}
          accessibilityRole="button"
          accessibilityLabel={`Log ${c.name}, ${c.meta}`}
          testID={`from-plan-${c.id}`}
          style={({ pressed }) => [styles.row, lift(), pressed && { opacity: pressedOpacity }]}
        >
          <View style={styles.flex}>
            <Text style={font(800, 15)}>{c.name}</Text>
            <Text style={[font(500, 13), foodText.muted]}>{c.meta}</Text>
          </View>
          <Text style={font(800, 14)}>Log</Text>
        </Pressable>
      ))}
      <Toast message={error} onHide={() => setError(null)} testID="from-plan-error" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, padding: 14, borderRadius: radius.card, backgroundColor: palette.card },
});
