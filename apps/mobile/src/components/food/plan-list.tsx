import { Pressable, StyleSheet, Text, View } from 'react-native';
import { contentsLine, mealFactsLine, mealTitle, planListTitle, planRowStatus, planTotalsLine, type IsoDate, type PlanRowKind } from '@caltracker/shared';
import { BottomSheet, SheetScrollView } from '@/components/ui/bottom-sheet';
import { Divider } from '@/components/ui/divider';
import { Skeleton } from '@/components/ui/skeleton';
import { recipeMediaOf, type BookRecipe, type DayView, type MobilePlanItem, type RecipeMedia, type SlotView } from '@/lib/meal-plan-logic';
import { contentMaxWidth, nextRowFill, palette, pressedOpacity, radius, tileFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { CheckIcon, MealTile, PlanChoiceCard, PlanHero, PlanSlotCard } from './plan-parts';
import { ThinChevron } from './tab-icons';

/** The planned item a logged slot was eaten as: the "or" choice the meal is linked to, else the first shown. */
export function loggedChoice(s: SlotView): SlotView['shown'][number] | undefined {
  const id = s.meals[0]?.planItemId;
  return (id ? [...s.items, ...s.shown].find((i) => i.id === id) : undefined) ?? s.shown[0];
}

/** What a row of the plan list shows for one meal of the day. */
export function rowText(s: SlotView): { title: string; line: string | null } {
  if (!s.open) {
    const eaten = s.meals[0];
    const planned = s.shown[0]?.name ?? s.slot;
    if (s.state === 'as_planned') return { title: loggedChoice(s)?.name ?? planned, line: null };
    // Something else: what was actually eaten, named like the log list below (its name, else its foods, else its type).
    if (!eaten) return { title: planned, line: null };
    const foods = contentsLine((eaten.itemNames ?? []).filter((n) => n.trim()));
    return { title: eaten.name?.trim() || foods || mealTitle({ name: null, eatenAt: eaten.eatenAt, mealType: eaten.mealType ?? null }), line: null };
  }
  if (s.pick) return { title: s.choice ? 'Your picks' : 'Pick from your recipes', line: null };
  const or = s.shown.some((i) => i.altGroup != null);
  const title = s.shown.map((i) => i.name).join(or ? ' or ' : ' and ');
  const first = s.shown[0];
  const sum = or ? (first ? { kcal: first.kcal, protein: first.protein } : null) : s.shown.reduce((a, i) => ({ kcal: a.kcal + i.kcal, protein: a.protein + i.protein }), { kcal: 0, protein: 0 });
  return { title, line: sum ? mealFactsLine(sum.kcal, sum.protein) : null };
}

/**
 * Today's plan (nutrition mockup v17, screen 1): one card, a header ("Today's plan", "Planned 1,720 kcal · Eaten 410
 * kcal", See my plan) and a row per planned meal: picture (or the meal icon), meal, name, kcal · protein, a status chip
 * (As planned / Next up / Planned) and a chevron. The whole row opens: a planned meal opens its actions in a sheet, a
 * logged one opens the meal.
 */
export function PlanList({
  view,
  today,
  media,
  next,
  onOpenPlan,
  onOpenSlot,
  onOpenMeal,
}: {
  view: DayView;
  today: IsoDate;
  media: Record<string, RecipeMedia> | undefined;
  /** The meal on the Next up card (marked "Next up" today). */
  next: SlotView | null;
  onOpenPlan: () => void;
  onOpenSlot: (slot: SlotView) => void;
  onOpenMeal: (mealId: string, day: IsoDate) => void;
}) {
  const { lift } = useTheme();
  const slots = view.slots.filter((s) => s.items.length > 0);
  const allLogged = view.day === today && slots.length > 0 && slots.every((s) => !s.open);
  return (
    <View style={[styles.card, next ? styles.pull : null, lift()]} testID="plan-list">
      <View style={styles.head}>
        <View style={styles.flex}>
          <View style={styles.titleRow}>
            <Text style={font(800, 15)} accessibilityRole="header" testID="plan-list-title">
              {planListTitle(view.day, today)}
            </Text>
            {allLogged ? <Chip kind="as_planned" label="All logged" testID="plan-all-logged" /> : null}
          </View>
          <Text style={[font(500, 13), foodText.muted]} testID="plan-totals">
            {planTotalsLine(view.planned?.kcal ?? null, view.eaten?.kcal ?? null)}
          </Text>
        </View>
        <Pressable onPress={onOpenPlan} accessibilityRole="button" accessibilityLabel="See my plan" testID="plan-see-plan" hitSlop={6} style={({ pressed }) => [styles.seePlan, pressed && { opacity: pressedOpacity }]}>
          <Text style={font(700, 14)}>See my plan</Text>
          <ThinChevron size={16} />
        </Pressable>
      </View>
      {slots.map((s) => {
        const key = s.slot.toLowerCase();
        const status = planRowStatus({ state: s.state, open: s.open, swapped: s.swapped, isNext: view.day === today && s === next });
        const { title, line } = rowText(s);
        // The picture goes with the name: the logged "or" choice once eaten as planned, none beside something else.
        const first = s.open ? s.shown[0] : loggedChoice(s);
        const photo = first && s.open && !s.pick ? recipeMediaOf(media, first).photoUrl : s.state === 'as_planned' && first ? recipeMediaOf(media, first).photoUrl : null;
        const meal = s.meals[0];
        const onPress = s.open ? () => onOpenSlot(s) : meal ? () => onOpenMeal(meal.id, meal.eatenOn) : undefined;
        return (
          <Pressable
            key={s.slot}
            onPress={onPress}
            disabled={!onPress}
            accessibilityRole="button"
            accessibilityLabel={[s.slot, title, line, status.label].filter(Boolean).join(', ')}
            accessibilityHint={s.open ? 'Opens Log this and Swap' : 'Opens the meal'}
            testID={`plan-row-${key}`}
            style={({ pressed }) => [styles.row, status.kind === 'next' && styles.rowNext, pressed && { opacity: pressedOpacity }]}
          >
            <Divider edge="top" />
            <MealTile url={photo} size={40} radius={12} />
            <View style={styles.flex}>
              <Text style={foodText.overline}>{s.slot}</Text>
              <Text style={font(800, 15)} numberOfLines={2}>
                {title}
              </Text>
              {line ? <Text style={[font(500, 13), foodText.muted]}>{line}</Text> : null}
            </View>
            <Chip kind={status.kind} label={status.label} testID={`plan-row-status-${key}`} />
            <ThinChevron size={18} color={palette.text2} />
          </Pressable>
        );
      })}
    </View>
  );
}

function Chip({ kind, label, testID }: { kind: PlanRowKind; label: string; testID?: string }) {
  const ok = kind === 'as_planned';
  return (
    <View style={[styles.chip, ok && styles.chipOk, kind === 'next' && styles.chipNext, kind === 'swapped' && styles.chipSwapped]} testID={testID}>
      {ok ? <CheckIcon size={13} /> : null}
      <Text style={[font(800, 12), ok ? styles.okText : kind === 'next' || kind === 'swapped' ? null : foodText.muted, kind === 'swapped' && styles.swappedText]} maxFontSizeMultiplier={1.4}>
        {label}
      </Text>
    </View>
  );
}

/** Loading: the list's shape in grey (a title, then three rows with a tile, two lines and a chip). */
export function PlanListSkeleton() {
  return (
    <View style={styles.card} accessible accessibilityLabel="Loading" testID="plan-list-loading">
      <View style={styles.skelHead}>
        <Skeleton width="40%" height={16} />
        <Skeleton width="62%" height={12} />
      </View>
      {[0, 1, 2].map((n) => (
        <View key={n} style={styles.skelRow}>
          <Divider edge="top" />
          <Skeleton width={44} height={44} radius={12} />
          <View style={styles.skelLines}>
            <Skeleton width="30%" height={10} />
            <Skeleton width="70%" height={14} />
          </View>
          <Skeleton width={72} height={24} radius={12} />
        </View>
      ))}
    </View>
  );
}

/**
 * Tap any planned row: the same actions as the Next up card, in a short sheet (mockup board "m-sheet"). A meal with two
 * items or a choice shows a Log per item (PlanChoiceCard); a recipe-book slot keeps its card (Pick meals).
 */
export function PlanSlotSheet({
  slot,
  heading,
  logLabel,
  media,
  busy,
  book,
  onClose,
  onLog,
  onSwap,
  onPick,
  onUndo,
  onElse,
  onViewRecipe,
}: {
  slot: SlotView | null;
  heading: string;
  logLabel: string;
  media: Record<string, RecipeMedia> | undefined;
  busy: string | null;
  book: readonly BookRecipe[];
  onClose: () => void;
  onLog: (slot: SlotView, item: MobilePlanItem) => void;
  onSwap: (slot: SlotView) => void;
  onPick: (slot: SlotView) => void;
  onUndo: (slot: SlotView) => void;
  onElse: (slot: SlotView) => void;
  onViewRecipe: (recipeId: string) => void;
}) {
  const simple = slot && !slot.pick && !slot.several && slot.shown.length === 1;
  const several = slot && !slot.pick && slot.shown.length > 1;
  return (
    <BottomSheet visible={slot !== null} onClose={onClose} dragToDismiss sheetTestID="plan-row-sheet" bottomPad={{ extra: 16 }} sheetStyle={styles.sheet}>
      <SheetScrollView contentContainerStyle={styles.sheetColumn}>
        <View style={styles.grabber} accessibilityElementsHidden importantForAccessibility="no" />
        {slot && simple ? (
          <PlanHero
            inline
            slot={slot}
            media={media}
            busy={busy}
            heading={heading}
            logLabel={logLabel}
            onLog={(item) => onLog(slot, item)}
            onSwap={() => onSwap(slot)}
            onUndo={() => onUndo(slot)}
            onElse={() => onElse(slot)}
            onViewRecipe={onViewRecipe}
          />
        ) : slot && several ? (
          <PlanChoiceCard slot={slot} media={media} busy={busy} onLog={(item) => onLog(slot, item)} onSwap={() => onSwap(slot)} onUndo={() => onUndo(slot)} onElse={() => onElse(slot)} />
        ) : slot ? (
          <PlanSlotCard
            slot={slot}
            busy={busy}
            book={book}
            onLog={(item) => onLog(slot, item)}
            onSwap={() => onSwap(slot)}
            onPick={() => onPick(slot)}
            onUndo={() => onUndo(slot)}
            onElse={() => onElse(slot)}
          />
        ) : null}
      </SheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  skelHead: { gap: 8, paddingVertical: 12, paddingHorizontal: 12 },
  skelRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingHorizontal: 12 },
  skelLines: { flex: 1, gap: 6 },
  /* Mockup: 10 pt between Next up and this card; the screen's block gap is 14. */
  pull: { marginTop: -4 },
  card: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.line, backgroundColor: tileFill, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingVertical: 8, paddingHorizontal: 12 },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  seePlan: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44 },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingVertical: 8, paddingHorizontal: 12 },
  rowNext: { backgroundColor: nextRowFill },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 24, paddingHorizontal: 10, borderRadius: 99, backgroundColor: palette.fill },
  chipOk: { backgroundColor: palette.successBg },
  chipNext: { backgroundColor: tileFill },
  chipSwapped: { backgroundColor: tileFill, borderWidth: 1.5, borderColor: palette.primary },
  okText: { color: palette.successText },
  swappedText: { color: palette.copperText },
  // The page colour, so the outlined card stands out (mockup v19 state 1).
  sheet: { backgroundColor: palette.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 8, paddingHorizontal: 16 },
  grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: palette.line, marginBottom: 12 },
  sheetColumn: { width: '100%', maxWidth: contentMaxWidth, alignSelf: 'center' },
});
