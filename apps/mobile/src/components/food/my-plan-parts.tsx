import { Image, Pressable, StyleSheet, Text, View, type ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { MEAL_PLAN_TEXT, MY_PLAN_TEXT, futureLogReason, itemFacts, sheetDayLabel, stripDayNote, type IsoDate } from '@caltracker/shared';
import { BottomSheet, Divider, SheetScrollView, Skeleton } from '@/components/ui';
import { bottomSheetStyle } from '@/components/ui/painter-logger';
import type { MealCard } from '@/lib/my-meal-plan-cards';
import type { MobilePlanItem } from '@/lib/meal-plan-logic';
import { itemLine } from '@/lib/meal-plan-logic';
import { mealCardEdge, mealCardShadow, mealTileEdge, palette, pressedOpacity, radius, tileFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { font, foodText } from './food-type';
import { CheckIcon, SwapIcon } from './plan-parts';

// My meal plan, nutrition mockup v19 screen 2 (MJ, 20 Dec): a plain day strip, picture cards two per row, the
// tap-a-meal sheet and the one-row "Want a change?" card. Light and Dark come from the theme tokens.

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;
const LETTER = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** The app's accent: Deep Slate in Light, copper in Dark (as the tab bar). */
export function useAccent(): ColorValue {
  const { colors, scheme } = useTheme();
  return scheme === 'dark' ? colors.brand : colors.primary;
}

/** Monday-Sunday strip with no card and no dots: the chosen day is an outlined tile; "Today" and "Free" sit under the date. */
export function PlanDayStrip({ week, day, today, freeOf, onPick }: { week: IsoDate[]; day: IsoDate; today: IsoDate; freeOf: (d: IsoDate) => boolean; onPick: (d: IsoDate) => void }) {
  return (
    <View style={styles.strip} testID="meal-plan-strip">
      {week.map((d, i) => {
        const on = d === day;
        const note = stripDayNote(d, today, freeOf(d));
        return (
          <Pressable
            key={d}
            onPress={() => onPick(d)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${LETTER[i]} ${Number(d.slice(8))}${note ? `, ${note}` : ''}`}
            testID={`meal-plan-day-${d}`}
            style={({ pressed }) => [styles.dd, on && styles.ddOn, pressed && { opacity: pressedOpacity }]}
          >
            <Text style={[font(700, 12), foodText.muted]}>{LETTER[i]}</Text>
            <Text style={font(800, 17)}>{Number(d.slice(8))}</Text>
            <Text style={[font(700, 11), note === 'Free' && foodText.muted]}>{note ?? ' '}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function UndoIcon({ size = 16 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </Svg>
  );
}
function BookIcon({ size = 17 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z" />
    </Svg>
  );
}
function ChatIcon({ color }: { color: ColorValue }) {
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M4 5h16v11H9l-5 4z" />
    </Svg>
  );
}

/** The neutral fork-and-knife on every no-photo meal (look-check v21): ink colour, not a per-meal icon. */
function MealNeutralIcon({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={palette.text2} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M7 3v8M4 3v5a3 3 0 006 0V3M7 11v10M17 3c-2 2-3 5-3 8h3v10" />
    </Svg>
  );
}

function CardChip({ card }: { card: MealCard }) {
  if (!card.chip) return null;
  const ok = card.chipKind === 'logged';
  return (
    <View style={[styles.chip, ok && styles.chipOk]} testID={`meal-card-chip-${card.slot.toLowerCase()}`}>
      {ok ? <CheckIcon size={12} /> : card.chipKind === 'swapped' ? <SwapIcon size={12} /> : null}
      <Text style={[font(800, 12), ok && styles.okText]}>{card.chip}</Text>
    </View>
  );
}

/**
 * One meal as a card of the same size as its neighbour: the picture (cooking time on it, chip top left, a small round
 * Swap top right while not logged) or, with no photo, the meal-type icon tile; then LABEL, name and kcal · protein.
 */
export function MealPictureCard({ card, onOpen, onSwap, onUndo, onPick, busy }: { card: MealCard; onOpen: () => void; onSwap: () => void; onUndo: () => void; onPick: () => void; busy: boolean }) {
  const key = card.slot.toLowerCase();
  const swapBtn = card.swap ? (
    <Pressable onPress={onSwap} disabled={busy} accessibilityRole="button" accessibilityLabel={`Swap ${card.slot}`} hitSlop={8} testID={`meal-card-swap-${key}`} style={({ pressed }) => [styles.swapRound, busy && styles.half, pressed && { opacity: pressedOpacity }]}>
      <SwapIcon size={14} />
    </Pressable>
  ) : null;
  const hasActions = card.undo || card.pick;
  // The card is a plain View: the open tap covers the picture and words only, and Swap / Undo / Pick are siblings, so
  // VoiceOver and Maestro reach them (a Pressable parent hides nested buttons on iOS).
  return (
    <View testID={`meal-card-${key}`} style={styles.card}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${card.slot}, ${card.title}, ${card.line}${card.chip ? `, ${card.chip}` : ''}`} testID={`meal-card-open-${key}`} style={({ pressed }) => [styles.openArea, pressed && { opacity: pressedOpacity }]}>
        {card.photoUrl ? (
          <View style={styles.photoBox}>
            <Image source={{ uri: card.photoUrl }} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors accessible={false} testID={`meal-card-photo-${key}`} />
            <View style={styles.photoTop}>
              <CardChip card={card} />
              <View style={styles.flex} />
              {card.swap ? <View style={styles.swapSpacer} /> : null}
            </View>
            {card.minutes !== null ? (
              <View style={styles.minutes}>
                <Text style={font(800, 12)}>{card.minutes} min</Text>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.textTop}>
            <View style={styles.iconTile}>
              <MealNeutralIcon />
            </View>
          </View>
        )}
        <View style={[styles.cardText, hasActions && styles.cardTextTight]}>
          {!card.photoUrl && card.chip ? (
            <View style={styles.chipLine}>
              <CardChip card={card} />
            </View>
          ) : null}
          <Text style={[font(800, 12), foodText.muted, styles.caps]}>{card.slot}</Text>
          <Text style={font(800, 16)} testID={`meal-card-title-${key}`}>
            {card.title}
          </Text>
          <Text style={[font(500, 13), foodText.muted]}>{card.line}</Text>
          {card.plannedNote ? <Text style={[font(500, 13), foodText.muted]}>{card.plannedNote}</Text> : null}
        </View>
      </Pressable>
      {swapBtn ? <View style={card.photoUrl ? styles.swapPhoto : styles.swapText}>{swapBtn}</View> : null}
      {hasActions ? (
        <View style={styles.actions}>
          {card.undo ? (
            <Pressable onPress={onUndo} disabled={busy} accessibilityRole="button" accessibilityLabel={`Undo swap for ${card.slot}`} testID={`meal-card-undo-${key}`} style={({ pressed }) => [styles.outline, busy && styles.half, pressed && { opacity: pressedOpacity }]}>
              <UndoIcon />
              <Text style={font(800, 14)}>Undo</Text>
            </Pressable>
          ) : null}
          {card.undo ? (
            <Text style={[font(500, 12), foodText.muted]} testID={`meal-card-undo-note-${key}`}>
              {MY_PLAN_TEXT.undoNote}
            </Text>
          ) : null}
          {card.pick ? (
            <Pressable onPress={onPick} disabled={busy} accessibilityRole="button" testID={`meal-card-pick-${key}`} style={({ pressed }) => [styles.outline, busy && styles.half, pressed && { opacity: pressedOpacity }]}>
              <Text style={font(800, 14)}>{card.pickLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** The cards two per row, all the same size (one per row above the large text size). */
export function MealGrid({ children, oneColumn }: { children: React.ReactNode[]; oneColumn: boolean }) {
  if (oneColumn) return <View style={styles.grid}>{children}</View>;
  const rows: React.ReactNode[][] = [];
  children.forEach((c, i) => (i % 2 === 0 ? rows.push([c]) : rows[rows.length - 1].push(c)));
  return (
    <View style={styles.grid}>
      {rows.map((r, i) => (
        <View key={i} style={styles.gridRow}>
          {r.map((c, j) => (
            <View key={j} style={styles.cell}>
              {c}
            </View>
          ))}
          {r.length === 1 ? <View style={styles.cell} /> : null}
        </View>
      ))}
    </View>
  );
}

/** "Fits your target" as drawn: a green pill with a tick and the words. */
export function FitsPill({ label }: { label: string }) {
  return (
    <View style={[styles.chip, styles.chipOk]} testID="meal-plan-total-chip">
      <CheckIcon size={12} />
      <Text style={[font(800, 12), styles.okText]}>{label}</Text>
    </View>
  );
}

/**
 * The tap-a-meal sheet (state 1): picture, "DINNER · TUE 22 DEC", name, facts; "Log this" and Swap; then View recipe and
 * Log other as two equal halves. A day that has not come keeps Log this at half strength with the reason under it.
 * Several items list one by one, each with its own Log this.
 */
export function MealSheet({
  card,
  day,
  busy,
  error,
  onClose,
  onLog,
  onSwap,
  onRecipe,
  onOther,
}: {
  card: MealCard | null;
  day: IsoDate;
  busy: string | null;
  error: string | null;
  onClose: () => void;
  onLog: (item: MobilePlanItem) => void;
  onSwap: () => void;
  onRecipe: (recipeId: string) => void;
  onOther: () => void;
}) {
  const { scheme } = useTheme();
  const s = card?.view;
  // A day that has not come names its weekday (Fable v16): "You can log this on Wednesday."
  const reason = s?.logReason ? futureLogReason(day) : null;
  const off = !!reason || busy !== null;
  const saving = (id: string) => busy === `log:${card?.slot}:${id}`;
  const one = s && s.shown.length === 1 && s.logItemId ? s.shown[0] : null;
  const choose = card?.chip === 'Choose one' && !!s && s.several;
  const facts = card ? [card.line, card.minutes !== null ? `${card.minutes} min` : null].filter(Boolean).join(' · ') : '';
  return (
    <BottomSheet visible={card !== null} onClose={onClose} dragToDismiss sheetTestID="meal-sheet" sheetStyle={[styles.sheet, bottomSheetStyle(scheme)]}>
      {card && s ? (
        <SheetScrollView contentContainerStyle={styles.sheetBody}>
          <View style={styles.grab} {...hidden} />
          {choose ? (
            <View style={styles.chooseCard} testID="meal-sheet-choose">
              <View style={styles.chooseHead}>
                <Text style={font(800, 16)} accessibilityRole="header">
                  {card.slot}
                </Text>
                <Text style={[font(500, 13), foodText.muted]}>Choose one</Text>
              </View>
              {s.shown.map((i, n) => (
                <View key={i.id}>
                  {n > 0 ? (
                    <View style={styles.orLine} accessibilityRole="text" accessibilityLabel="or">
                      <View style={styles.orRule} />
                      <Text style={[font(800, 11), foodText.muted, styles.orWord]}>OR</Text>
                      <View style={styles.orRule} />
                    </View>
                  ) : null}
                  <View style={styles.chooseBox}>
                    <View style={styles.chooseTile}>
                      <MealNeutralIcon />
                    </View>
                    <View style={styles.flex}>
                      <Text style={font(800, 15)}>{i.name}</Text>
                      <Text style={[font(500, 13), foodText.muted]}>{itemFacts(i)}</Text>
                    </View>
                    <Pressable onPress={() => onLog(i)} disabled={off} accessibilityRole="button" accessibilityLabel={`Log ${i.name}`} accessibilityState={{ disabled: off }} testID={`meal-sheet-log-${i.id}`} style={({ pressed }) => [styles.logSmall, off && styles.half, pressed && { opacity: pressedOpacity }]}>
                      <Text style={font(800, 14)}>{saving(i.id) ? 'Saving…' : 'Log'}</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
              {reason ? (
                <Text style={[font(500, 12), foodText.muted]} testID="meal-sheet-reason">
                  {reason}
                </Text>
              ) : null}
              {error ? (
                <Text style={[font(700, 13), styles.error]} testID="meal-sheet-error" accessibilityLiveRegion="polite">
                  {error}
                </Text>
              ) : null}
              <View style={styles.chooseFoot}>
                <Divider edge="top" />
                <Pressable onPress={onSwap} disabled={busy !== null} accessibilityRole="button" testID="meal-sheet-swap" hitSlop={6} style={({ pressed }) => [styles.footBtn, pressed && { opacity: pressedOpacity }]}>
                  <SwapIcon />
                  <Text style={font(800, 14)}>Swap meal</Text>
                </Pressable>
                <Pressable onPress={onOther} accessibilityRole="button" testID="meal-sheet-other" hitSlop={6} style={({ pressed }) => [styles.footBtn, styles.footEnd, pressed && { opacity: pressedOpacity }]}>
                  <Text style={font(800, 14)}>{MEAL_PLAN_TEXT.logSomethingElse}</Text>
                </Pressable>
              </View>
            </View>
          ) : (
          <View style={styles.sheetCard}>
            <View style={styles.sheetHead}>
              {card.photoUrl ? <Image source={{ uri: card.photoUrl }} style={styles.thumb} accessible={false} /> : (
                <View style={styles.iconTile}>
                  <MealNeutralIcon />
                </View>
              )}
              <View style={styles.flex}>
                <Text style={[font(800, 12), foodText.muted, styles.caps]}>{sheetDayLabel(card.slot, day)}</Text>
                <Text style={[foodText.title, styles.sheetTitle]} accessibilityRole="header">
                  {card.title}
                </Text>
                <Text style={[font(500, 13), foodText.muted]}>{facts}</Text>
              </View>
            </View>
            {s.several
              ? s.shown.map((i) => (
                  <View key={i.id} style={styles.itemRow}>
                    <View style={styles.flex}>
                      <Text style={font(700, 15)}>{i.name}</Text>
                      <Text style={[font(500, 13), foodText.muted]}>{itemLine(i)}</Text>
                    </View>
                    <Pressable onPress={() => onLog(i)} disabled={off} accessibilityRole="button" accessibilityLabel={`${MEAL_PLAN_TEXT.logThis}: ${i.name}`} testID={`meal-sheet-log-${i.id}`} style={({ pressed }) => [styles.outline, off && styles.half, pressed && { opacity: pressedOpacity }]}>
                      <Text style={font(800, 14)}>{saving(i.id) ? 'Saving…' : MEAL_PLAN_TEXT.logThis}</Text>
                    </Pressable>
                  </View>
                ))
              : null}
            <View style={styles.sheetActions}>
              {one ? (
                <Pressable onPress={() => onLog(one)} disabled={off} accessibilityRole="button" accessibilityState={{ disabled: off }} accessibilityHint={reason ?? undefined} testID="meal-sheet-log" style={({ pressed }) => [styles.primary, styles.flex, off && styles.half, pressed && { opacity: pressedOpacity }]}>
                  <Text style={[font(800, 15), styles.onPrimary]}>{saving(one.id) ? 'Saving…' : MEAL_PLAN_TEXT.logThis}</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={onSwap} disabled={busy !== null} accessibilityRole="button" testID="meal-sheet-swap" style={({ pressed }) => [styles.outline, styles.bigOutline, !one && styles.flex, busy !== null && styles.half, pressed && { opacity: pressedOpacity }]}>
                <SwapIcon size={28} />
                <Text style={font(800, 15)}>Swap</Text>
              </Pressable>
            </View>
            {reason && (one || s.several) ? (
              <Text style={[font(500, 13), foodText.muted]} testID="meal-sheet-reason">
                {reason}
              </Text>
            ) : null}
            {error ? (
              <Text style={[font(700, 13), styles.error]} testID="meal-sheet-error" accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}
            <View style={styles.halves}>
              {card.recipeId ? (
                <Pressable onPress={() => onRecipe(card.recipeId as string)} accessibilityRole="button" testID="meal-sheet-recipe" style={({ pressed }) => [styles.half2, styles.halfRule, pressed && { opacity: pressedOpacity }]}>
                  <BookIcon />
                  <Text style={font(800, 14)}>View recipe</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={onOther} accessibilityRole="button" testID="meal-sheet-other" style={({ pressed }) => [styles.half2, pressed && { opacity: pressedOpacity }]}>
                <Text style={font(800, 14)}>{MEAL_PLAN_TEXT.logSomethingElse}</Text>
              </Pressable>
            </View>
          </View>
          )}
        </SheetScrollView>
      ) : null}
    </BottomSheet>
  );
}

/** "Your coach set this plan. Want a change?" left, an outlined "Message coach" right, on one row (wraps at large text). */
function ForkKnifeIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M5 3v7a2 2 0 0 0 2 2h0a2 2 0 0 0 2-2V3M7 12v9M17 21V3c-2.2 1.2-3 3.6-3 6.5V13h3" />
    </Svg>
  );
}
function CalculatorIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM8 6h8v4H8zM8.5 14h.01M12 14h.01M15.5 14h.01M8.5 18h.01M12 18h.01M15.5 18h.01" />
    </Svg>
  );
}

/** The free day / outside-plan buttons as drawn (s2-state5): icon over the word, three equal outlined tiles in a row. */
export function FreeDayButtons({ onFromPlan, onFromRecipes, onType }: { onFromPlan: () => void; onFromRecipes: () => void; onType: () => void }) {
  const tile = (label: string, icon: React.ReactNode, onPress: () => void, testID: string) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID} style={({ pressed }) => [styles.freeTile, pressed && { opacity: pressedOpacity }]}>
      {icon}
      <Text style={font(800, 13)} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.freeRow} testID="plan-free-actions">
      {tile('From my plan', <ForkKnifeIcon />, onFromPlan, 'plan-free-from-plan')}
      {tile('From recipes', <BookIcon size={20} />, onFromRecipes, 'plan-free-from-recipes')}
      {tile('Quick add', <CalculatorIcon />, onType, 'plan-free-type')}
    </View>
  );
}

export function ChangeCard({ onMessage }: { onMessage: () => void }) {
  const accent = useAccent();
  return (
    <View style={[styles.changeCard]} testID="meal-plan-readonly">
      <Text style={[font(700, 14), styles.flex, styles.changeText]}>{MY_PLAN_TEXT.change}</Text>
      <Pressable onPress={onMessage} accessibilityRole="button" accessibilityLabel="Message your coach" testID="meal-plan-message-coach" hitSlop={4} style={({ pressed }) => [styles.outline, styles.bigOutline, { borderColor: accent }, pressed && { opacity: pressedOpacity }]}>
        <ChatIcon color={accent} />
        <Text style={[font(800, 15), { color: accent }]}>Message coach</Text>
      </Pressable>
    </View>
  );
}

/** While loading: grey shapes where the strip, heading and four cards go. */
export function MyPlanSkeleton() {
  return (
    <View style={styles.grid} testID="meal-plan-loading" accessibilityLabel="Loading your meal plan">
      <Skeleton height={44} radius={12} />
      <Skeleton height={64} radius={14} />
      <Skeleton width="55%" height={20} />
      <View style={styles.gridRow}>
        <View style={styles.cell}><Skeleton height={190} radius={radius.card} /></View>
        <View style={styles.cell}><Skeleton height={190} radius={radius.card} /></View>
      </View>
      <View style={styles.gridRow}>
        <View style={styles.cell}><Skeleton height={190} radius={radius.card} /></View>
        <View style={styles.cell}><Skeleton height={190} radius={radius.card} /></View>
      </View>
    </View>
  );
}


const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  caps: { textTransform: 'uppercase', letterSpacing: 0.6 },
  half: { opacity: 0.5 },
  strip: { flexDirection: 'row', gap: 2 },
  dd: { flex: 1, minHeight: 64, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 1, borderWidth: 1.5, borderColor: 'transparent' },
  ddOn: { borderColor: palette.text },
  grid: { gap: 12 },
  gridRow: { flexDirection: 'row', gap: 12, alignItems: 'stretch' },
  cell: { flex: 1, minWidth: 0 },
  card: { flex: 1, borderRadius: radius.card, overflow: 'hidden', borderWidth: 1, borderColor: mealCardEdge, backgroundColor: tileFill, boxShadow: mealCardShadow },
  photoBox: { flexGrow: 1, minHeight: 108, backgroundColor: palette.line },
  photoTop: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 10 },
  minutes: { position: 'absolute', right: 8, bottom: 8, paddingHorizontal: 9, minHeight: 24, borderRadius: 99, justifyContent: 'center', backgroundColor: tileFill },
  textTop: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 14 },
  iconTile: { width: 48, height: 48, borderRadius: 14, borderWidth: 1, borderColor: mealTileEdge, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.fill },
  openArea: { flexGrow: 1 },
  cardText: { gap: 3, padding: 14 },
  cardTextTight: { paddingBottom: 3 },
  actions: { gap: 3, paddingHorizontal: 14, paddingBottom: 14 },
  swapSpacer: { width: 28, height: 28 },
  swapPhoto: { position: 'absolute', top: 10, right: 10 },
  swapText: { position: 'absolute', top: 24, right: 14 },
  chipLine: { flexDirection: 'row', marginBottom: 4 },
  swapRound: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center', backgroundColor: tileFill },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 24, paddingHorizontal: 10, borderRadius: 99, backgroundColor: palette.fill },
  chipOk: { backgroundColor: palette.successBg },
  okText: { color: palette.successText },
  outline: { minHeight: 44, paddingHorizontal: 18, borderRadius: radius.pill, borderWidth: 1.5, borderColor: palette.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'flex-start', marginTop: 6 },
  bigOutline: { minHeight: 48, marginTop: 0, alignSelf: 'auto' },
  primary: { minHeight: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primary },
  onPrimary: { color: palette.onPrimary },
  sheet: { borderTopLeftRadius: radius.card + 2, borderTopRightRadius: radius.card + 2 },
  chooseCard: { gap: 10, padding: 12, borderRadius: radius.card, borderWidth: 1, borderColor: palette.line, backgroundColor: tileFill },
  chooseHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  chooseBox: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.fill },
  chooseTile: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: mealTileEdge, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.fill },
  orLine: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 2 },
  orRule: { flex: 1, height: 1, backgroundColor: palette.line },
  orWord: { letterSpacing: 1 },
  logSmall: { minWidth: 56, minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center', backgroundColor: tileFill },
  chooseFoot: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 6 },
  footBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 4 },
  footEnd: { marginLeft: 'auto' },
  sheetBody: { gap: 10, padding: 16 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: palette.line },
  sheetCard: { gap: 12, padding: 14, borderRadius: radius.card, borderWidth: 1, borderColor: palette.brand },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 64, height: 64, borderRadius: 12, backgroundColor: palette.line },
  sheetTitle: { fontSize: 20, lineHeight: 24 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sheetActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  error: { color: palette.error },
  halves: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line, marginHorizontal: -14, marginBottom: -14 },
  half2: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  halfRule: { borderRightWidth: StyleSheet.hairlineWidth, borderColor: palette.line },
  changeCard: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.line, backgroundColor: tileFill },
  changeText: { minWidth: 140 },
  freeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  freeTile: { flexGrow: 1, flexBasis: 90, minHeight: 64, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 14, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center', gap: 4 },
});
