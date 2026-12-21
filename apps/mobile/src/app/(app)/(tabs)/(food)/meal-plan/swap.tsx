import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { MEAL_TYPES, localToday } from '@caltracker/shared';
import { font, foodText } from '@/components/food/food-type';
import { PlanPhoto, useOneColumn } from '@/components/food/plan-photo';
import { ForkKnifeIcon } from '@/components/food/icons';
import { SHEET_ENTER_MS, claimsSheetDrag, sheetDragOffset, sheetDragRelease } from '@/lib/bottom-sheet-motion';
import { CheckIcon, SwapIcon } from '@/components/food/plan-parts';
import { Button, Divider, ErrorText, Screen } from '@/components/ui';
import { useReduceMotion } from '@/components/ui/button';
import { CloseButton } from '@/components/ui/nav-buttons';
import { recipeMediaOf, swapOptions, type MobilePlanItem, type SwapOption } from '@/lib/meal-plan-logic';
import { coachFirst } from '@/lib/tasks-logic';
import { useCoachProfile } from '@/lib/use-coach-profile';
import { useMealPlan } from '@/lib/use-meal-plan';
import { palette, pressedOpacity, radius, softTileEdge } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/** "today's" or "Tuesday's", for the sheet title. */
function dayPossessive(day: string, today: string): string {
  if (day === today) return 'today’s';
  return `${new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}’s`;
}

/** "lunch" → "lunches", "dinner" → "dinners". */
const plural = (slot: string) => (/(ch|sh|s|x)$/i.test(slot) ? `${slot.toLowerCase()}es` : `${slot.toLowerCase()}s`);

/** The grey difference pill ("About the same kcal", "+80 kcal"). */
function ComparePill({ text, testID }: { text: string; testID?: string }) {
  return (
    <View style={styles.pill} testID={testID}>
      <Text style={font(700, 12)}>{text}</Text>
    </View>
  );
}

/** "✓ Picked": on the picture's top-left corner of a card, or on the right of a list row. */
function PickedChip({ inline = false }: { inline?: boolean }) {
  return (
    <View style={[styles.picked, inline ? styles.pickedInline : styles.pickedCorner]} testID="swap-picked">
      <CheckIcon size={13} />
      <Text style={[font(800, 12), { color: palette.successText }]}>Picked</Text>
    </View>
  );
}

/** "610 kcal · 44 g protein" for the planned meal. */
function plannedLine(i: MobilePlanItem): string {
  return `${Math.round(i.kcal)} kcal · ${Math.round(i.protein)} g protein`;
}

/**
 * Swap from your plan (mockup 7): what is planned now, then other meals of the same slot in this plan, then meals from
 * the plan's other slots. Picking one saves it for that day and meal (any day of the plan, nothing is logged); the coach gets one bell line; targets stay.
 */
export default function SwapFromPlanScreen() {
  const router = useRouter();
  // Swipe down on the top strip: the sheet follows the finger and closes past the usual distance or speed (bottom-sheet-motion).
  const drag = useRef(new Animated.Value(0)).current;
  const closeRef = useRef(() => {});
  const reduceMotion = useReduceMotion();
  const reduceRef = useRef(reduceMotion);
  reduceRef.current = reduceMotion;
  // The sheet slides in by itself (the screen only fades, so the dim never slides); Reduce Motion: no slide, no spring.
  const { height: windowHeight } = useWindowDimensions();
  const enter = useRef(new Animated.Value(reduceMotion ? 0 : 1)).current;
  useEffect(() => {
    if (!reduceRef.current) Animated.timing(enter, { toValue: 0, duration: SHEET_ENTER_MS, easing: Easing.out((t: number) => Easing.cubic(t)), useNativeDriver: true }).start();
  }, [enter]);
  const settle = (toValue: number) => {
    if (reduceRef.current) drag.setValue(toValue);
    else Animated.spring(drag, { toValue, useNativeDriver: true }).start();
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => claimsSheetDrag(g.dx, g.dy),
        onPanResponderMove: (_e, g) => drag.setValue(sheetDragOffset(g.dy, reduceRef.current)),
        onPanResponderRelease: (_e, g) => {
          if (sheetDragRelease(g.dy, g.vy) === 'close') closeRef.current();
          else settle(0);
        },
        onPanResponderTerminate: () => settle(0),
      }),
    [drag],
  );
  const { lift } = useTheme();
  const params = useLocalSearchParams<{ day?: string; slot?: string }>();
  const day = (params.day ?? localToday());
  const slot = MEAL_TYPES.find((m) => m === params.slot);
  const plan = useMealPlan(day);
  // Close once: not while a swap is saving, and not again after the save went back.
  const closed = useRef(false);
  const close = () => {
    if (closed.current || plan.busy !== null) return;
    closed.current = true;
    router.back();
  };
  closeRef.current = close;
  // Android back (or anything that leaves the screen) while a save finishes must not go back a second time.
  useEffect(() => () => { closed.current = true; }, []);
  const options = useMemo(() => (plan.data && plan.view && slot ? swapOptions(plan.data, plan.view.plan, slot) : null), [plan.data, plan.view, slot]);

  const [picked, setPicked] = useState<string | null>(null);
  const oneColumn = useOneColumn();
  const media = plan.data?.media;
  const plannedFirst = options?.planned[0];
  const plannedPhoto = plannedFirst ? recipeMediaOf(media, plannedFirst).photoUrl : null;

  async function confirm() {
    if (!slot || !picked) return;
    if (await plan.swap(slot, picked) && !closed.current) {
      closed.current = true;
      router.back();
    }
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
        {on ? <PickedChip /> : null}
        <View style={styles.optionText}>
          <Text style={font(800, 15)}>{o.name}</Text>
          <Text style={[font(500, 13), foodText.muted]}>{o.meta}</Text>
          {o.compare ? <ComparePill text={o.compare} testID={`swap-compare-${o.id}`} /> : null}
        </View>
      </Pressable>
    );
  };
  const grid = (list: SwapOption[]) => (
    <View style={styles.grid} accessibilityRole="radiogroup">
      {list.map(card)}
    </View>
  );
  // Other slots' meals: one list card, a row each (picture tile, LABEL, name, kcal · protein, the difference on the right).
  const rows = (list: SwapOption[]) => (
    <View style={[styles.listCard, lift()]} accessibilityRole="radiogroup">
      {list.map((o, n) => {
        const on = picked === o.id;
        const photo = recipeMediaOf(media, o).photoUrl;
        return (
          <View key={o.id}>
            {n > 0 ? <Divider edge="top" inset={68} thickness={StyleSheet.hairlineWidth} /> : null}
            <Pressable
              onPress={() => setPicked(o.id)}
              disabled={plan.busy !== null}
              accessibilityRole="radio"
              accessibilityLabel={`${o.name}, ${o.slot}, ${o.meta}${o.compare ? `, ${o.compare}` : ''}`}
              accessibilityState={{ selected: on, disabled: plan.busy !== null }}
              testID={`swap-option-${o.id}`}
              style={({ pressed }) => [styles.row, on && styles.rowOn, plan.busy !== null && { opacity: 0.5 }, pressed && { opacity: pressedOpacity }]}
            >
              <View style={styles.tile}>{photo ? <PlanPhoto url={photo} height={44} width={44} testID={`swap-photo-${o.id}`} /> : <ForkKnifeIcon size={20} />}</View>
              <View style={styles.flex}>
                <Text style={[font(800, 11), foodText.muted, styles.up]}>{o.slot}</Text>
                <Text style={font(800, 15)}>{o.name}</Text>
                <Text style={[font(500, 13), foodText.muted]}>{o.meta}</Text>
              </View>
              {on ? <PickedChip inline /> : o.compare ? <ComparePill text={o.compare} testID={`swap-compare-${o.id}`} /> : null}
            </Pressable>
          </View>
        );
      })}
    </View>
  );
  const coach = coachFirst(useCoachProfile()?.name);
  const coachLabel = coach ? `Coach ${coach}` : 'Your coach';

  return (
    <View style={styles.modal}>
      {/* The dim area above the sheet closes it (a bottom sheet drawn by us: edge to edge, as in mockup v19 screen 3). */}
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityElementsHidden importantForAccessibility="no" testID="swap-scrim" />
      <Animated.View
        style={[styles.sheet, { transform: [{ translateY: Animated.add(drag, enter.interpolate({ inputRange: [0, 1], outputRange: [0, windowHeight] })) }] }]}
        accessibilityViewIsModal
        onAccessibilityEscape={close}
      >
        {/* Swipe down from the top strip (grab bar and title) closes the sheet; the close button stays tappable on the right. */}
        <View style={styles.dragStrip} {...pan.panHandlers} testID="swap-drag-strip" />
    <Screen
      inSheet
      header={
        <View>
          <View style={styles.grabber} accessibilityElementsHidden importantForAccessibility="no" />
          <View style={styles.header}>
            <View style={styles.flex}>
              <View style={styles.titleRow}>
                <SwapIcon size={22} />
                <Text style={[foodText.title, styles.titleText]} accessibilityRole="header" testID="swap-title">
                  {slot ? `Swap ${dayPossessive(day, plan.today)} ${slot.toLowerCase()}` : 'Swap a meal'}
                </Text>
              </View>
              <Text style={[font(500, 14), foodText.muted]}>Pick another meal from your plan.</Text>
            </View>
            <CloseButton testID="swap-back" onPress={close} />
          </View>
        </View>
      }
      footer={
        options && slot && (options.sameSlot.length > 0 || options.other.length > 0) ? (
          <View style={styles.footer}>
            {/* Nothing picked: the kit's disabled look (neutral fill, outline, muted label) as drawn in mockup v19 state 1; the reason is the line below. */}
            <Button title="Swap meal" icon={<SwapIcon size={18} color={picked ? palette.onPrimary : palette.text} />} iconFirst onPress={() => void confirm()} disabled={!picked} busy={plan.busy !== null} testID="swap-confirm" />
            <Text style={[font(500, 13), foodText.muted, styles.center]} testID="swap-note">
              {picked ? `${coachLabel} gets a short note. Your targets stay the same. You can undo this any time.` : 'Pick a meal'}
            </Text>
          </View>
        ) : undefined
      }
    >
      {options && slot ? (
        <>
          <View style={[styles.planned, lift()]}>
            <View style={styles.tile}>{plannedPhoto ? <PlanPhoto url={plannedPhoto} height={48} width={48} testID="swap-planned-photo" /> : <ForkKnifeIcon size={20} />}</View>
            <View style={styles.flex}>
              <Text style={[font(800, 12), foodText.muted, styles.up]}>Planned</Text>
              {options.planned.map((i) => (
                <View key={i.id}>
                  <Text style={font(800, 15)}>{i.kind === 'pick' ? 'Pick from your recipe book' : i.name}</Text>
                  <Text style={[font(500, 13), foodText.muted]}>{plannedLine(i)}</Text>
                </View>
              ))}
            </View>
          </View>
          <View style={styles.section} testID="swap-same-slot">
            <Text style={font(800, 17)} accessibilityRole="header">Other {plural(slot)} in your plan</Text>
            {options.sameSlot.length > 0 ? grid(options.sameSlot) : <Text style={[font(500, 14), foodText.muted]}>No other {plural(slot)} in this plan.</Text>}
          </View>
          {options.other.length > 0 ? (
            <View style={styles.section} testID="swap-other">
              <Text style={font(800, 17)} accessibilityRole="header">Other meals in your plan</Text>
              {rows(options.other)}
            </View>
          ) : null}
        </>
      ) : (
        <Text style={[font(500, 15), foodText.muted]} testID="swap-empty">
          {plan.status === 'loading' ? 'Loading…' : 'Nothing is planned for this meal. You can log something else from the Food tab.'}
        </Text>
      )}
      {plan.error ? <ErrorText code="meal_plan_save_failed" testID="swap-error">{plan.error}</ErrorText> : null}
    </Screen>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  modal: { flex: 1, justifyContent: 'flex-end', backgroundColor: palette.scrim },
  dragStrip: { position: 'absolute', top: 0, left: 0, right: 72, height: 64, zIndex: 2 },
  sheet: { height: '90%', backgroundColor: palette.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: palette.line, marginBottom: 12 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  flex: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleText: { flex: 1, fontSize: 26, lineHeight: 30 },
  planned: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.card, backgroundColor: palette.card },
  tile: { width: 44, height: 44, borderRadius: 10, overflow: 'hidden', backgroundColor: palette.fill, borderWidth: 1, borderColor: softTileEdge, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 10 },
  up: { textTransform: 'uppercase', letterSpacing: 0.6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  option: { overflow: 'hidden', borderRadius: radius.card, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: palette.card },
  optionText: { gap: 3, padding: 10 },
  optionOn: { borderColor: palette.primary },
  half: { width: '48%', flexGrow: 1 },
  full: { width: '100%' },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: palette.surface, marginTop: 2 },
  picked: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: palette.successBg },
  pickedCorner: { position: 'absolute', top: 8, left: 8 },
  pickedInline: { alignSelf: 'center' },
  listCard: { borderRadius: radius.card, backgroundColor: palette.card, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1.5, borderColor: 'transparent', borderRadius: radius.card },
  rowOn: { borderColor: palette.primary },
  footer: { gap: 6 },
  center: { textAlign: 'center' },
});
