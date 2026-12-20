import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MEAL_TYPES, localToday } from '@caltracker/shared';
import { font, foodText } from '@/components/food/food-type';
import { PlanPhoto, useOneColumn } from '@/components/food/plan-photo';
import { SwapIcon } from '@/components/food/plan-parts';
import { Button, ErrorText, Screen } from '@/components/ui';
import { CloseButton } from '@/components/ui/nav-buttons';
import { itemLine, recipeMediaOf, swapOptions, type SwapOption } from '@/lib/meal-plan-logic';
import { useMealPlan } from '@/lib/use-meal-plan';
import { palette, pressedOpacity, radius } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** "today's" or "Tuesday's", for the sheet title. */
function dayPossessive(day: string, today: string): string {
  if (day === today) return 'today’s';
  return `${new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}’s`;
}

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

  const [picked, setPicked] = useState<string | null>(null);
  const oneColumn = useOneColumn();
  const media = plan.data?.media;

  async function confirm() {
    if (!slot || !picked) return;
    if (await plan.swap(slot, picked)) router.back();
  }
  const card = (o: SwapOption) => {
    const on = picked === o.id;
    const photo = recipeMediaOf(media, o).photoUrl;
    return (
      <Pressable
        key={o.id}
        onPress={() => setPicked(o.id)}
        disabled={plan.busy !== null}
        accessibilityRole="radio"
        accessibilityLabel={`${o.name}, ${o.meta}${o.compare ? `, ${o.compare}` : ''}`}
        accessibilityState={{ selected: on, disabled: plan.busy !== null }}
        testID={`swap-option-${o.id}`}
        style={({ pressed }) => [styles.option, oneColumn ? styles.full : styles.half, on && styles.optionOn, plan.busy !== null && { opacity: 0.5 }, pressed && { opacity: pressedOpacity }]}
      >
        <PlanPhoto url={photo} testID={`swap-photo-${o.id}`} />
        <Text style={font(800, 15)}>{o.name}</Text>
        <Text style={[font(500, 13), foodText.muted]}>{o.meta}</Text>
        {o.compare ? (
          <Text style={[font(700, 13), foodText.muted]} testID={`swap-compare-${o.id}`}>
            {o.compare}
          </Text>
        ) : null}
        {on ? <Text style={font(800, 13)}>Picked</Text> : null}
      </Pressable>
    );
  };
  const grid = (list: SwapOption[]) => (
    <View style={styles.grid} accessibilityRole="radiogroup">
      {list.map(card)}
    </View>
  );
  const coach = 'Your coach';

  return (
    <Screen
      inSheet
      header={
        <View style={styles.header}>
          <CloseButton testID="swap-back" onPress={() => router.back()} />
          <View style={styles.flex}>
            <View style={styles.titleRow}>
              <SwapIcon size={22} />
              <Text style={[foodText.title, styles.flex]} accessibilityRole="header" testID="swap-title">
                {slot ? `Swap ${dayPossessive(day, plan.today)} ${slot.toLowerCase()}` : 'Swap a meal'}
              </Text>
            </View>
            <Text style={[font(500, 14), foodText.muted]}>Pick another meal from your plan</Text>
          </View>
        </View>
      }
      footer={
        options && slot && (options.sameSlot.length > 0 || options.other.length > 0) ? (
          <View style={styles.footer}>
            {/* Nothing picked: the same primary button at 50% (UI rules 4.2); it stays focusable and does nothing, the line below says why. */}
            <View style={!picked ? styles.notReady : undefined}>
              <Button title="Swap meal" onPress={() => { if (picked) void confirm(); }} busy={plan.busy !== null} testID="swap-confirm" />
            </View>
            <Text style={[font(500, 13), foodText.muted, styles.center]} testID="swap-note">
              {picked ? `${coach} gets a short note. Your targets stay the same. You can undo this any time.` : 'Pick a meal'}
            </Text>
          </View>
        ) : undefined
      }
    >
      {options && slot ? (
        <>
          <View style={[styles.planned, lift()]}>
            <Text style={[font(800, 12), foodText.muted, styles.up]}>Planned now</Text>
            {options.planned.map((i) => (
              <View key={i.id}>
                <Text style={font(800, 15)}>{i.kind === 'pick' ? 'Pick from your recipe book' : i.name}</Text>
                <Text style={[font(500, 13), foodText.muted]}>{itemLine(i)}</Text>
              </View>
            ))}
          </View>
          {options.sameSlot.length > 0 ? (
            <View style={styles.section} testID="swap-same-slot">
              <Text style={[font(800, 12), foodText.muted, styles.up]}>Other {slot.toLowerCase()}s in your plan</Text>
              {grid(options.sameSlot)}
            </View>
          ) : null}
          {options.other.length > 0 ? (
            <View style={styles.section} testID="swap-other">
              <Text style={[font(800, 12), foodText.muted, styles.up]}>Other meals in your plan</Text>
              {grid(options.other)}
            </View>
          ) : null}
          {options.sameSlot.length === 0 && options.other.length === 0 ? <Text style={[font(500, 14), foodText.muted]}>There is no other meal in your plan to swap for.</Text> : null}
        </>
      ) : (
        <Text style={[font(500, 15), foodText.muted]} testID="swap-empty">
          {plan.status === 'loading' ? 'Loading…' : 'Nothing is planned for this meal. You can log something else from the Food tab.'}
        </Text>
      )}
      {plan.error ? <ErrorText code="meal_plan_save_failed" testID="swap-error">{plan.error}</ErrorText> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  notReady: { opacity: 0.5 },
  planned: { gap: 6, padding: 14, borderRadius: radius.card, backgroundColor: palette.card },
  section: { gap: 8 },
  up: { textTransform: 'uppercase', letterSpacing: 0.6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  option: { gap: 4, padding: 10, borderRadius: radius.card, borderWidth: 1.5, borderColor: palette.line, backgroundColor: palette.card, minHeight: 56 },
  optionOn: { borderColor: palette.primary },
  half: { width: '48%', flexGrow: 1 },
  full: { width: '100%' },
  footer: { gap: 6 },
  center: { textAlign: 'center' },
});
