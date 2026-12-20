import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MEAL_TYPES, MEAL_PLAN_TEXT, localToday, shortDayLabel } from '@caltracker/shared';
import { font, foodText } from '@/components/food/food-type';
import { Screen, Toast } from '@/components/ui';
import { BackButton } from '@/components/ui/nav-buttons';
import { itemLine, swapOptions, type SwapOption } from '@/lib/meal-plan-logic';
import { useMealPlan } from '@/lib/use-meal-plan';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * Swap from your plan (mockup 7): what is planned now, then other meals of the same slot in this plan, then meals from
 * the plan's other slots. Picking one saves it for that day and meal (any day of the plan, nothing is logged); the coach gets one bell line; targets stay.
 */
export default function SwapFromPlanScreen() {
  const router = useRouter();
  const { lift } = useTheme();
  const params = useLocalSearchParams<{ day?: string; slot?: string }>();
  const day = (params.day ?? localToday());
  const slot = MEAL_TYPES.find((m) => m === params.slot);
  const plan = useMealPlan(day);
  const options = useMemo(() => (plan.data && plan.view && slot ? swapOptions(plan.data, plan.view.plan, slot) : null), [plan.data, plan.view, slot]);

  async function pick(o: SwapOption) {
    if (!slot) return;
    if (await plan.swap(slot, o.id)) router.back();
  }
  const row = (o: SwapOption) => (
    <View key={o.id}>
    <View style={styles.rule} />
    <Pressable
      onPress={() => void pick(o)}
      disabled={plan.busy !== null}
      accessibilityRole="button"
      accessibilityLabel={`Pick ${o.name}, ${o.meta}${o.compare ? `, ${o.compare}` : ""}`}
      accessibilityState={{ disabled: plan.busy !== null }}
      testID={`swap-option-${o.id}`}
      style={({ pressed }) => [styles.option, plan.busy !== null && { opacity: 0.5 }, pressed && { opacity: pressedOpacity }]}
    >
      <View style={styles.flex}>
        <Text style={font(800, 15)}>{o.name}</Text>
        <Text style={[font(500, 13), foodText.muted]}>{o.meta}</Text>
        {o.compare ? <Text style={[font(700, 13), foodText.muted]} testID={`swap-compare-${o.id}`}>{o.compare}</Text> : null}
      </View>
      <View style={styles.pill}>
        <Text style={font(800, 13)}>Pick</Text>
      </View>
    </Pressable>
    </View>
  );

  return (
    <Screen>
      <View style={styles.header}>
        <BackButton testID="swap-back" accessibilityLabel="Back" fallback="/food" />
        <View style={styles.flex}>
          <Text style={[font(700, 13), foodText.muted]}>{slot ? `${shortDayLabel(day, plan.today)} ${slot.toLowerCase()}` : ''}</Text>
          <Text style={foodText.title} accessibilityRole="header" testID="swap-title">
            Swap from your plan
          </Text>
        </View>
      </View>
      {options && slot ? (
        <>
          <View style={[styles.card, lift()]}>
            <Text style={[font(800, 12), foodText.muted, styles.up]}>Planned now</Text>
            {options.planned.map((i) => (
              <View key={i.id}>
                <Text style={font(800, 15)}>{i.kind === 'pick' ? 'Pick from your recipe book' : i.name}</Text>
                <Text style={[font(500, 13), foodText.muted]}>{itemLine(i)}</Text>
              </View>
            ))}
          </View>
          {options.sameSlot.length > 0 ? (
            <View style={[styles.card, lift()]} testID="swap-same-slot">
              <Text style={[font(800, 12), foodText.muted, styles.up]}>Other {slot.toLowerCase()}s in {plan.data?.assignment.name}</Text>
              {options.sameSlot.map(row)}
            </View>
          ) : null}
          {options.other.length > 0 ? (
            <View style={[styles.card, lift()]} testID="swap-other">
              <Text style={[font(800, 12), foodText.muted, styles.up]}>Other meals in your plan</Text>
              {options.other.map(row)}
            </View>
          ) : null}
          {options.sameSlot.length === 0 && options.other.length === 0 ? <Text style={[font(500, 14), foodText.muted]}>There is no other meal in your plan to swap for.</Text> : null}
          <Text style={[font(500, 13), foodText.muted]} testID="swap-note">
            Your coach will see that you swapped. Your targets stay the same.
          </Text>
        </>
      ) : (
        <Text style={[font(500, 15), foodText.muted]} testID="swap-empty">
          {plan.status === 'loading' ? 'Loading…' : `Nothing is planned for this meal. ${MEAL_PLAN_TEXT.logSomethingElse} from Food.`}
        </Text>
      )}
      <Toast message={plan.error} onHide={plan.clearError} testID="swap-error" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  card: { gap: 6, padding: 14, borderRadius: radius.card, backgroundColor: palette.card },
  up: { textTransform: 'uppercase', letterSpacing: 0.6 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: palette.line },
  pill: { minHeight: 44, paddingHorizontal: 16, borderRadius: 99, borderWidth: 1.5, borderColor: palette.line, justifyContent: 'center' },
});
