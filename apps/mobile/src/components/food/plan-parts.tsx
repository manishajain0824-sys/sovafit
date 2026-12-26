import { Fragment, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type ColorValue } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { heroMoreLinks, MEAL_PLAN_TEXT, mealFactsLine, slotGroupHead, type FitChip as FitChipData } from '@caltracker/shared';
import type { RecipeMedia } from '@/lib/meal-plan-logic';
import { itemLine, pickLines, recipeMediaOf, slotChipLabel, type BookRecipe, type DayView, type MobilePlanItem, type SlotView } from '@/lib/meal-plan-logic';
import { macroColor, palette, planCardEdge, pressedOpacity, radius, tileEdge, tileFill } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { fontFamilyFor } from '@/theme/fonts';
import { font, foodText } from './food-type';
import { MenuSheet } from '@/components/ui/menu-sheet';
import { Divider } from '@/components/ui/divider';
import { MoreIcon } from './icons';
import { BookIcon, MealIcon } from './tab-icons';

// N4 mockups 7-8 (owner approved v45): the "Next" card, planned meal cards with Log this / Swap / Log something else,
// and the tick / arrow chips. Wording is neutral; no red for a difference. A chip tap tells what it means (a toast).

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no' } as const;
const line = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round', strokeWidth: 2.2 } as const;

export function CheckIcon({ size = 14, color = palette.successText }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...line} stroke={color} {...hidden}>
      <Path d="M5 12.5l4.5 4.5L19 7" />
    </Svg>
  );
}
/** MJ's Replace icon (symbol #replaced): only for the calendar grids' "Swapped" cell and key line (screen 7). */
export function ReplacedIcon({ size = 17 }: { size?: number }) {
  return (
    <Svg width={Math.max(17, size)} height={Math.max(17, size)} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Rect x={3.5} y={13.5} width={8.5} height={8.5} rx={2.5} />
      <Path d="M13 3.5c-3.2 0-5.2 2-5.2 5v2M4.8 7.8l3 3 3-3" />
      <Circle cx={17.5} cy={7} r={3.7} strokeDasharray="2.9 2.91" />
    </Svg>
  );
}

/** The loop icon (mockups v8/v12, symbol #swap): every Swap button, the swap sheet title, "Swap meal" and "Swapped" labels. */
export function SwapIcon({ size = 16, color = palette.text }: { size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M17 2l4 4-4 4M3 11V9.5A3.5 3.5 0 0 1 6.5 6H21M7 22l-4-4 4-4M21 13v1.5a3.5 3.5 0 0 1-3.5 3.5H3" />
    </Svg>
  );
}

/** The Shuffle icon (symbol #other) for "Something else". */
export function ShuffleIcon({ size = 17 }: { size?: number }) {
  return (
    <Svg width={Math.max(17, size)} height={Math.max(17, size)} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...hidden}>
      <Path d="M18 14l4 4-4 4M18 2l4 4-4 4M2 18h2a4 4 0 0 0 3.3-1.7l5.4-8.6A4 4 0 0 1 16 6h6M2 6h2a4 4 0 0 1 3.6 2.2M22 18h-6a4 4 0 0 1-3.3-1.8l-.4-.5" />
    </Svg>
  );
}

/** The number's chip with no words: a tick (fits), an arrow and % (under / over) or a dash (free). `onHint` says what it means. */
export function FitChipView({ chip, onHint, testID }: { chip: FitChipData; onHint: (text: string) => void; testID?: string }) {
  const ok = chip.icon === 'tick';
  const arrow = chip.icon === 'down' || chip.icon === 'up';
  return (
    <Pressable
      onPress={() => onHint(chip.label)}
      accessibilityRole="button"
      accessibilityLabel={chip.label}
      testID={testID}
      hitSlop={8}
      style={({ pressed }) => [styles.chip, ok && styles.chipOk, arrow && styles.chipWarn, pressed && { opacity: pressedOpacity }]}
    >
      {ok ? <CheckIcon /> : <Text style={[font(800, 12), arrow ? styles.warnText : foodText.muted]}>{chip.icon === 'down' ? '↓ ' : chip.icon === 'up' ? '↑ ' : '– '}{chip.text}</Text>}
    </Pressable>
  );
}

/** A small text chip (As planned, Swapped within plan, Something else). */
export function StateChip({ label, ok, testID }: { label: string; ok?: boolean; testID?: string }) {
  return (
    <View style={[styles.chip, ok && styles.chipOk]} testID={testID}>
      {ok ? <CheckIcon size={12} /> : null}
      <Text style={[font(800, 12), ok ? styles.okText : foodText.muted]}>{label}</Text>
    </View>
  );
}

/** A free day (nothing planned): two ways to log without leaving the plan's side of the app (mockups v8). */
export function FreeDayActions({ onFromPlan, onFromRecipes, onType }: { onFromPlan: () => void; onFromRecipes: () => void; onType: () => void }) {
  return (
    <View style={styles.actions} testID="plan-free-actions">
      <PillButton label="From my plan" testID="plan-free-from-plan" onPress={onFromPlan} />
      <PillButton label="From recipes" testID="plan-free-from-recipes" onPress={onFromRecipes} />
      <PillButton label="Quick add" testID="plan-free-type" onPress={onType} />
    </View>
  );
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** The day card: the next meal, "Planned 1,522 kcal . Eaten 380 kcal" and a bar. A free day says so. */
export function PlanDayCard({ view, line: heading, onOpen }: { view: DayView; line: string; onOpen: () => void }) {
  const { lift } = useTheme();
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`${heading}. Opens My meal plan`}
      testID="plan-day-card"
      style={({ pressed }) => [styles.card, lift(), pressed && { opacity: pressedOpacity }]}
    >
      <Text style={[font(800, 15)]} testID="plan-next-line">
        {heading}
      </Text>
      {view.plan.free ? (
        <Text style={[font(500, 13), foodText.muted]}>Nothing planned. Log anything you like.</Text>
      ) : (
        <>
          <View style={styles.totals}>
            <Text style={[font(500, 13), foodText.muted]} testID="plan-planned">
              {MEAL_PLAN_TEXT.planned} <Text style={font(800, 14)}>{view.planned ? fmt(view.planned.kcal) : '–'}</Text> kcal
            </Text>
            <Text style={[font(500, 13), foodText.muted]} testID="plan-eaten">
              {MEAL_PLAN_TEXT.eaten} <Text style={font(800, 14)}>{view.eaten ? fmt(view.eaten.kcal) : MEAL_PLAN_TEXT.notLogged}</Text>
              {view.eaten ? ' kcal' : ''}
            </Text>
          </View>
          <View style={styles.track} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[styles.fill, { width: `${view.barPct}%` }]} />
          </View>
        </>
      )}
    </Pressable>
  );
}

export function PillButton({ label, primary, big, disabled, onPress, testID, icon, hint }: { label: string; primary?: boolean; /** 48 pt tall (the Next up card). */ big?: boolean; disabled?: boolean; onPress: () => void; testID: string; icon?: React.ReactNode; hint?: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      testID={testID}
      style={({ pressed }) => [styles.pill, big && styles.pillBig, primary && styles.pillPrimary, disabled && (primary ? styles.pillOffFilled : styles.pillOff), pressed && { opacity: pressedOpacity }]}
    >
      {icon}
      <Text style={[font(800, big ? 16 : 14), primary && !disabled && styles.onPrimary, disabled && foodText.muted]}>{label}</Text>
    </Pressable>
  );
}

/**
 * One planned meal of the day that is not logged yet: the planned items (or the meal you swapped in, marked "Swapped" with an
 * Undo; or your picks) with "Log this" (disabled with a short reason on a day that has not come), Swap / Pick meals (any day
 * of the plan; they only save your choice) and "Log something else".
 */
export function PlanSlotCard({
  slot,
  busy,
  book,
  onLog,
  onSwap,
  onPick,
  onUndo,
  onElse,
}: {
  slot: SlotView;
  busy: string | null;
  book: readonly BookRecipe[];
  onLog: (item: MobilePlanItem) => void;
  onSwap: () => void;
  onPick: () => void;
  onUndo: () => void;
  onElse: () => void;
}) {
  const { lift } = useTheme();
  const key = slot.slot.toLowerCase();
  const off = !!slot.logReason || busy !== null;
  // Swap and Pick are open on any day of the plan; only logging a meal ahead of its day is blocked.
  const busyOnly = busy !== null;
  const pickChoice = slot.choice?.kind === 'pick' ? slot.choice : null;
  const pickItem = slot.items.find((i) => i.kind === 'pick') ?? null;
  const only = !slot.several && !slot.pick ? (slot.shown[0] ?? null) : null;
  const canLogPick = pickChoice !== null && pickItem !== null;
  const loggable = only !== null || canLogPick || slot.several;
  return (
    <View style={[styles.card, lift()]} testID={`plan-slot-${key}`}>
      <View style={styles.head}>
        <Text style={font(800, 16)} accessibilityRole="header">
          {slot.slot}
        </Text>
        <StateChip label={slot.swapped ? 'Swapped' : pickChoice ? 'Your picks' : MEAL_PLAN_TEXT.planned} testID={slot.swapped ? `plan-swapped-${key}` : undefined} />
      </View>
      {pickChoice ? (
        <View>
          {pickLines(pickChoice, book).map((p, n) => (
            <Text key={n} style={font(700, 15)} testID={`plan-pick-line-${key}-${n}`}>
              {p.text}
            </Text>
          ))}
          {pickItem ? <Text style={[font(500, 13), foodText.muted]}>{itemLine(pickItem)}</Text> : null}
        </View>
      ) : (
        slot.shown.map((i, n) => {
          const choice = slot.shown.length > 1 && i.altGroup != null;
          return (
            <View key={i.id}>
              {n > 0 ? <Text style={[font(700, 12), foodText.muted, styles.or]}>{choice ? 'or' : 'and'}</Text> : null}
              <View style={styles.item}>
                <View style={styles.flex}>
                  <Text style={font(700, 15)} testID={`plan-item-${i.id}`}>
                    {i.kind === 'pick' ? 'Pick from your recipe book' : i.name}
                  </Text>
                  <Text style={[font(500, 13), foodText.muted]}>{itemLine(i)}</Text>
                </View>
                {slot.several && i.kind !== 'pick' ? <PillButton label={MEAL_PLAN_TEXT.logThis} testID={`plan-log-${i.id}`} disabled={off} onPress={() => onLog(i)} /> : null}
              </View>
            </View>
          );
        })
      )}
      <View style={styles.actions}>
        {slot.pick ? (
          <>
            {canLogPick ? <PillButton primary label={MEAL_PLAN_TEXT.logThis} testID={`plan-log-${key}`} disabled={off} onPress={() => onLog(pickItem)} /> : null}
            <PillButton primary={!canLogPick} label={pickChoice ? 'Change picks' : 'Pick meals'} testID={`plan-pick-${key}`} disabled={busyOnly} onPress={onPick} />
          </>
        ) : only ? (
          <PillButton primary label={MEAL_PLAN_TEXT.logThis} testID={`plan-log-${key}`} disabled={off} onPress={() => onLog(only)} />
        ) : null}
        {!slot.pick ? <PillButton label="Swap" testID={`plan-swap-${key}`} disabled={busyOnly} icon={<SwapIcon size={28} />} onPress={onSwap} /> : null}
        {slot.choice ? (
          <Pressable onPress={onUndo} disabled={busyOnly} accessibilityRole="button" accessibilityLabel={`Undo ${slot.swapped ? 'swap' : 'picks'} for ${slot.slot}`} testID={`plan-undo-${key}`} hitSlop={6} style={({ pressed }) => [styles.quiet, busyOnly && { opacity: 0.5 }, pressed && { opacity: pressedOpacity }]}>
            <Text style={[font(700, 14), foodText.muted]}>Undo</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={onElse} accessibilityRole="button" testID={`plan-else-${key}`} hitSlop={6} style={({ pressed }) => [styles.quiet, pressed && { opacity: pressedOpacity }]}>
          <Text style={[font(700, 14), foodText.muted]}>{MEAL_PLAN_TEXT.logSomethingElse}</Text>
        </Pressable>
      </View>
      {slot.logReason && loggable ? (
        <Text style={[font(500, 12), foodText.muted]} testID={`plan-reason-${key}`}>
          {slot.logReason}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * The Food tab's Next up card (nutrition mockup v17, screen 1): a 64 pt picture (the meal icon when there is none,
 * never an empty block) beside "NEXT UP · LUNCH", the name in the serif and "520 kcal · 42 g protein · 15 min"; then
 * Log this (the one main button), Swap and a "more" button holding View recipe and Log other. Another day names the
 * day instead of "Next up". `inline` is the same meal in the row sheet: View recipe and Log other show as two links.
 * A swapped-in meal says so and offers Undo swap. Large text: the buttons wrap ("Log this" first), nothing is cut.
 */
export function PlanHero({
  slot,
  media,
  busy,
  heading,
  logLabel = MEAL_PLAN_TEXT.logThis,
  inline = false,
  onLog,
  onSwap,
  onUndo,
  onElse,
  onViewRecipe,
  onMenuOpen,
}: {
  slot: SlotView;
  media: Record<string, RecipeMedia> | undefined;
  busy: string | null;
  /** "Next up", or the day's name. */
  heading: string;
  /** "Log this", or "Log on Wednesday" on a day that has not come (heroLogLabel). */
  logLabel?: string;
  inline?: boolean;
  onLog: (item: MobilePlanItem) => void;
  onSwap: () => void;
  onUndo: () => void;
  onElse: () => void;
  onViewRecipe: (recipeId: string) => void;
  /** Told when the "more" menu opens and closes: Food does not change its day under it. Keep it stable. */
  onMenuOpen?: (open: boolean) => void;
}) {
  const { lift } = useTheme();
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    if (!moreOpen) return;
    onMenuOpen?.(true);
    return () => onMenuOpen?.(false);
  }, [moreOpen, onMenuOpen]);
  const item = slot.shown[0];
  if (!item) return null;
  const key = slot.slot.toLowerCase();
  const { photoUrl, minutes, recipeId } = recipeMediaOf(media, item);
  const off = !!slot.logReason || busy !== null;
  // A day that has not come: the button names the day, so no reason line and no "more" (mockup v18 s1-state6).
  const ahead = logLabel !== MEAL_PLAN_TEXT.logThis;
  const facts = mealFactsLine(item.kcal, item.protein, minutes);
  const menuItems = heroMoreLinks(recipeId !== null && recipeId !== undefined).map((l) =>
    l.key === 'recipe' && recipeId
      ? { label: l.label, testID: `plan-more-recipe-${key}`, icon: 'link' as const, onPress: () => onViewRecipe(recipeId) }
      : { label: l.label, testID: `plan-more-else-${key}`, icon: 'plus' as const, onPress: onElse },
  );
  return (
    <View style={[styles.card, lift(), styles.hero]} testID={inline ? `plan-sheet-${key}` : 'plan-hero'}>
      <View style={styles.heroBody}>
        <MealTile url={photoUrl} size={64} radius={16} testID="plan-hero-photo" />
        <View style={styles.flex}>
          <Text style={foodText.overline} testID={slot.swapped ? `plan-swapped-${key}` : 'plan-hero-heading'}>
            {inline ? `${slot.slot} · ${heading}` : `${heading} · ${slot.slot}`}
            {slot.swapped ? ' · swapped' : ''}
          </Text>
          <Text style={styles.serifName} testID={`plan-item-${item.id}`}>
            {item.name}
          </Text>
          <Text style={[font(500, 13), foodText.muted]}>{facts}</Text>
        </View>
      </View>
      <View style={styles.actions}>
        <View style={styles.logFirst}>
          <PillButton primary big label={logLabel} testID={`plan-log-${key}`} disabled={off} onPress={() => onLog(item)} />
        </View>
        {slot.swapped ? (
          <PillButton big label="Undo swap" testID={`plan-undo-${key}`} disabled={busy !== null} onPress={onUndo} />
        ) : (
          <PillButton big label="Swap" testID={`plan-swap-${key}`} disabled={busy !== null} icon={<SwapIcon size={20} />} onPress={onSwap} />
        )}
        {inline || ahead ? null : (
          <Pressable onPress={() => setMoreOpen(true)} accessibilityRole="button" accessibilityLabel="More: view recipe, log other" testID={`plan-more-${key}`} style={({ pressed }) => [styles.moreBtn, pressed && { opacity: pressedOpacity }]}>
            <MoreIcon dot={1.2} />
          </Pressable>
        )}
      </View>
      {inline && !ahead ? (
        <View style={styles.links}>
          <Divider edge="top" />
          {menuItems.map((m, n) => (
            <Pressable key={m.testID} onPress={m.onPress} accessibilityRole="button" testID={m.testID} style={({ pressed }) => [styles.link, pressed && { opacity: pressedOpacity }]}>
              {n > 0 ? <Divider edge="left" thickness={StyleSheet.hairlineWidth} /> : null}
              {m.icon === 'link' ? <BookIcon /> : null}
              <Text style={font(800, 14)}>{m.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <MenuSheet title={moreOpen ? '' : null} items={menuItems} onClose={() => setMoreOpen(false)} />
      )}
      {slot.logReason && !ahead ? (
        <Text style={[font(500, 13), foodText.muted]} testID={`plan-reason-${key}`}>
          {slot.logReason}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * A planned meal with several items, in the row sheet (mockup v18 s1-state2/3). Alternatives ("Choose one"): a box per
 * meal, each with its own small Log and an OR line between them, so it reads as a choice and neither is the main button.
 * The items of one meal ("2 items", the total in the heading): one tinted box with a thin line between the items and a
 * Log each. Swap meal and Log other act on the whole meal, so they sit below the boxes.
 */
export function PlanChoiceCard({
  slot,
  media,
  busy,
  onLog,
  onSwap,
  onUndo,
  onElse,
}: {
  slot: SlotView;
  media: Record<string, RecipeMedia> | undefined;
  busy: string | null;
  onLog: (item: MobilePlanItem) => void;
  onSwap: () => void;
  onUndo: () => void;
  onElse: () => void;
}) {
  const key = slot.slot.toLowerCase();
  const off = !!slot.logReason || busy !== null;
  const head = slotGroupHead(slot.shown);
  const row = (i: MobilePlanItem) => (
    <View style={styles.choiceRow}>
      <MealTile url={recipeMediaOf(media, i).photoUrl} size={44} radius={12} />
      <View style={styles.flex}>
        <Text style={font(800, 15)} testID={`plan-item-${i.id}`}>
          {i.name}
        </Text>
        <Text style={[font(500, 13), foodText.muted]}>{head.choice ? mealFactsLine(i.kcal, i.protein) : itemLine(i)}</Text>
      </View>
      <Pressable onPress={() => onLog(i)} disabled={off} accessibilityRole="button" accessibilityLabel={`Log ${i.name}`} accessibilityState={{ disabled: off }} testID={`plan-log-${i.id}`} style={({ pressed }) => [styles.logSmall, off && { opacity: 0.5 }, pressed && { opacity: pressedOpacity }]}>
        <Text style={font(800, 14)}>Log</Text>
      </Pressable>
    </View>
  );
  // An OR line between two alternatives of the same choice; a thin line between items eaten together.
  const orBefore = (n: number) => n > 0 && slot.shown[n]?.altGroup != null && slot.shown[n]?.altGroup === slot.shown[n - 1]?.altGroup;
  return (
    <View style={[styles.choiceCard, styles.sheetCard]} testID={`plan-slot-${key}`}>
      <View style={styles.choiceHead}>
        <Text style={font(800, 16)} accessibilityRole="header">
          {slot.slot}
        </Text>
        <Text style={[font(500, 13), foodText.muted, styles.flex]} testID={`plan-group-note-${key}`}>
          {slot.swapped ? 'Swapped' : head.note}
        </Text>
        {head.total ? (
          <Text style={[font(500, 13), foodText.muted]}>
            <Text style={[font(800, 13), styles.ink]}>{head.total.kcal}</Text>
            {head.total.rest ? ` · ${head.total.rest}` : ''}
          </Text>
        ) : null}
      </View>
      {head.choice ? (
        slot.shown.map((i, n) => (
          <Fragment key={i.id}>
            {n > 0 ? <OrLine /> : null}
            <View style={styles.choiceBox}>{row(i)}</View>
          </Fragment>
        ))
      ) : (
        <View style={styles.andBox}>
          {slot.shown.map((i, n) => (
            <View key={i.id}>
              {orBefore(n) ? <OrLine /> : n > 0 ? <Divider edge="top" /> : null}
              {row(i)}
            </View>
          ))}
        </View>
      )}
      <View style={styles.choiceFoot}>
        <Divider edge="top" />
        <Pressable onPress={onSwap} disabled={busy !== null} accessibilityRole="button" testID={`plan-swap-${key}`} hitSlop={6} style={({ pressed }) => [styles.footBtn, pressed && { opacity: pressedOpacity }]}>
          <SwapIcon />
          <Text style={font(800, 14)}>Swap meal</Text>
        </Pressable>
        {slot.choice ? (
          <Pressable onPress={onUndo} disabled={busy !== null} accessibilityRole="button" accessibilityLabel={`Undo swap for ${slot.slot}`} testID={`plan-undo-${key}`} hitSlop={6} style={({ pressed }) => [styles.footBtn, pressed && { opacity: pressedOpacity }]}>
            <Text style={font(800, 14)}>Undo</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={onElse} accessibilityRole="button" testID={`plan-else-${key}`} hitSlop={6} style={({ pressed }) => [styles.footBtn, styles.footEnd, pressed && { opacity: pressedOpacity }]}>
          <Text style={font(800, 14)}>Log other</Text>
        </Pressable>
      </View>
      {slot.logReason ? (
        <Text style={[font(500, 12), foodText.muted]} testID={`plan-reason-${key}`}>
          {slot.logReason}
        </Text>
      ) : null}
    </View>
  );
}

/** "——— OR ———" between two alternatives. */
function OrLine() {
  return (
    <View style={styles.orLine} accessibilityRole="text" accessibilityLabel="or">
      <View style={styles.orRule}>
        <Divider edge="top" />
      </View>
      <Text style={[font(800, 11), foodText.muted, styles.orWord]}>OR</Text>
      <View style={styles.orRule}>
        <Divider edge="top" />
      </View>
    </View>
  );
}

/** A meal's picture, or the fork-and-knife icon in the same tile when it has none (never an empty picture block). */
export function MealTile({ url, size, radius: r, testID }: { url: string | null | undefined; size: number; radius: number; testID?: string }) {
  if (url) return <Image source={{ uri: url }} style={{ width: size, height: size, borderRadius: r, backgroundColor: palette.fill }} accessibilityIgnoresInvertColors accessible={false} testID={testID} />;
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: r }]} testID={testID ? `${testID}-none` : undefined}>
      <MealIcon size={20} />
    </View>
  );
}

/** Macro numbers as small chips: kcal ink, protein copper, carbs green, fat gold (the Food tab's colours). */
export function MacroChips({ m }: { m: { kcal: number; protein: number; carbs: number; fat: number } }) {
  const chip = (text: string, color: unknown) => (
    <View style={styles.mc}>
      <Text style={[font(800, 12), { color: color as string }]}>{text}</Text>
    </View>
  );
  return (
    <View style={styles.mcs}>
      {chip(`${Math.round(m.kcal)} kcal`, palette.text)}
      {chip(`${Math.round(m.protein)} g P`, macroColor.protein)}
      {chip(`${Math.round(m.carbs)} g C`, macroColor.carbs)}
      {chip(`${Math.round(m.fat)} g F`, macroColor.fat)}
    </View>
  );
}

export { slotChipLabel };

const styles = StyleSheet.create({
  card: { gap: 8, padding: 14, borderRadius: radius.card, borderWidth: 1, borderColor: planCardEdge, backgroundColor: tileFill },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  totals: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: palette.line },
  fill: { height: 8, borderRadius: 4, backgroundColor: palette.primary },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  flex: { flex: 1, minWidth: 0 },
  or: { paddingVertical: 2 },
  heroBody: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // After lift() (its hairline would hide the outline in Light). Outlined in the theme accent (the main button's colour: slate in Light, copper in Dark), as the screen's one hero card.
  hero: { padding: 12, gap: 10, borderWidth: 1, borderColor: palette.brand },
  serifName: { fontFamily: fontFamilyFor('serif', 700), fontSize: 19, lineHeight: 23, color: palette.text },
  tile: { backgroundColor: palette.fill, borderWidth: 1, borderColor: tileEdge, alignItems: 'center', justifyContent: 'center' },
  // The sheet's footer: two equal halves (View recipe | Log other) across the card, or one centred Log other.
  links: { flexDirection: 'row', marginHorizontal: -12, marginBottom: -12 },
  link: { flex: 1, flexDirection: 'row', gap: 8, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  pillBig: { minHeight: 48 },
  logFirst: { flexGrow: 1, flexBasis: 140 },
  moreBtn: { width: 48, height: 48, borderRadius: radius.pill, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  pill: { minHeight: 44, paddingHorizontal: 18, borderRadius: radius.pill, borderWidth: 1.5, borderColor: palette.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  pillPrimary: { backgroundColor: palette.primary, borderColor: palette.primary },
  pillOff: { backgroundColor: 'transparent', borderColor: palette.line },
  pillOffFilled: { backgroundColor: palette.fill, borderColor: palette.fill },
  ink: { color: palette.text },
  choiceCard: { gap: 10 },
  // The row sheet's "Choose one" / "and" meal: one outlined card holding the header, the boxes and the footer (mockup state 3).
  sheetCard: { padding: 12, borderRadius: radius.card, borderWidth: 1, borderColor: palette.line, backgroundColor: tileFill },
  choiceHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  choiceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 12, paddingVertical: 10 },
  choiceBox: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.line, backgroundColor: palette.fill },
  andBox: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: palette.line, backgroundColor: palette.fill },
  logSmall: { minWidth: 56, minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1.5, borderColor: palette.line, alignItems: 'center', justifyContent: 'center', backgroundColor: tileFill },
  orLine: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 2 },
  orRule: { flex: 1, height: 1 },
  orWord: { letterSpacing: 1 },
  choiceFoot: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 6 },
  footBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 4 },
  footEnd: { marginLeft: 'auto' },
  onPrimary: { color: palette.onPrimary },
  quiet: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
  mcs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  mc: { paddingHorizontal: 8, minHeight: 22, borderRadius: 99, justifyContent: 'center', backgroundColor: palette.fill },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 24, paddingHorizontal: 10, borderRadius: 99, backgroundColor: palette.fill },
  chipOk: { backgroundColor: palette.successBg },
  chipWarn: { backgroundColor: palette.warningBg },
  okText: { color: palette.successText },
  warnText: { color: palette.warning },
});
