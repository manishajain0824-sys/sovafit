import { useRef, type ReactNode } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { compactStripTitle, dayInitial, formatPlainDay, type IsoDate, type StripDay } from '@caltracker/shared';
import { palette, pressedOpacity } from '@/theme/theme';
import { painterCardStyle } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { ThinChevron } from './tab-icons';

/** Day tiles stop growing here, so seven still fit across a phone at the largest text sizes. */
const DAY_MAX_SCALE = 1.3;
/** Phones narrower than this (points) get "7 days" when the Today pill shows, so the row stays one line. */
const NARROW = 400;
/** The one-row header (arrows, title, switch, pill) stops growing with text here, so it fits an iPhone SE. */
const ROW_MAX_SCALE = 1.15;
/** A sideways swipe at least this far (points) pages a week. */
const SWIPE = 40;

/**
 * Food tab screen 1 (nutrition mockup v17): "‹ Last 7 days ›" with the Day | Week switch on the same row, then seven
 * days in one white card (weekday initial, date, a green dot on a day with meals). The picked day is a solid ink tile.
 * The arrows and a sideways swipe page a week; the forward arrow is off on the week ending today.
 */
export function DayStrip({
  title,
  days,
  selected,
  onPick,
  onEarlier,
  onLater,
  onToday,
  right,
}: {
  /** "Last 7 days" or the week's dates. */
  title: string;
  days: StripDay[];
  selected: IsoDate;
  onPick: (day: IsoDate) => void;
  /** One week back (null = at the oldest week). */
  onEarlier: (() => void) | null;
  /** One week forward (null = on the week ending today). */
  onLater: (() => void) | null;
  /** Jump to the current week and today; null (hidden) when today is already picked. */
  onToday?: (() => void) | null;
  /** The Day | Week switch, when the coach's weekly plan applies. */
  right?: ReactNode;
}) {
  const { scheme } = useTheme();
  const narrow = useWindowDimensions().width < NARROW;
  // The handlers change with the page, so the responder reads them through a ref.
  const steps = useRef({ onEarlier, onLater });
  steps.current = { onEarlier, onLater };
  const swipe = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderRelease: (_e, g) => {
        if (g.dx <= -SWIPE) steps.current.onLater?.();
        else if (g.dx >= SWIPE) steps.current.onEarlier?.();
      },
    }),
  ).current;
  return (
    <View style={styles.wrap}>
      <View style={styles.pagerRow}>
        <View style={styles.pager}>
          <Arrow direction="left" label="Earlier week" testID="food-older-day" disabled={onEarlier === null} onPress={() => onEarlier?.()} />
          <Text maxFontSizeMultiplier={ROW_MAX_SCALE} style={[font(800, 15), styles.title]} numberOfLines={1} accessibilityLabel={title} adjustsFontSizeToFit minimumFontScale={0.8} testID="food-strip-title" accessibilityRole="header">
            {compactStripTitle(title, onToday != null, narrow)}
          </Text>
          <Arrow direction="right" label="Later week" testID="food-newer-day" disabled={onLater === null} onPress={() => onLater?.()} />
        </View>
        {right ? <View style={styles.right}>{right}</View> : null}
        {/* A fixed slot: the pill's room is kept when it is hidden, so the row never changes shape when it shows or hides
            (one row: arrows and title, the compact Day | Week switch, the pill; MJ chose this layout, B). */}
        <View style={styles.todaySlot}>
          {onToday ? (
            // MJ-approved (option 2): a filled slate pill, top right of the row, only when today is not the picked day.
            <Pressable
              onPress={onToday}
              accessibilityRole="button"
              accessibilityLabel="Jump to today"
              testID="food-jump-today"
              hitSlop={{ top: 6, bottom: 6 }}
              style={({ pressed }) => [styles.todayPill, pressed && { opacity: pressedOpacity }]}
            >
              <Text maxFontSizeMultiplier={ROW_MAX_SCALE} numberOfLines={1} style={[font(700, 13), { color: palette.onPrimary }]}>
                Today
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={[painterCardStyle('tile', scheme), styles.strip]} testID="food-day-strip" {...swipe.panHandlers}>
        {days.map((d) => (
          <DayButton key={d.day} day={d} selected={d.day === selected} onPress={() => onPick(d.day)} />
        ))}
      </View>
    </View>
  );
}

function Arrow({ direction, label, onPress, disabled, testID }: { direction: 'left' | 'right'; label: string; onPress: () => void; disabled: boolean; testID: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      testID={testID}
      hitSlop={{ left: 4, right: 4 }}
      style={({ pressed }) => [styles.arrow, disabled && styles.disabled, pressed && { opacity: pressedOpacity }]}
    >
      <ThinChevron direction={direction} size={20} />
    </Pressable>
  );
}

function DayButton({ day, selected, onPress }: { day: StripDay; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const label = `${formatPlainDay(day.day)}${day.isToday ? ', today' : ''}${day.hasMeals ? ', meals logged' : ''}`;
  const ink = selected ? { color: colors.bg } : null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      testID={day.isToday ? 'food-day-today' : `food-day-${day.day}`}
      style={({ pressed }) => [styles.day, selected && { backgroundColor: colors.text }, pressed && { opacity: pressedOpacity }]}
    >
      <Text maxFontSizeMultiplier={DAY_MAX_SCALE} style={[font(500, 12), styles.dow, ink]}>
        {dayInitial(day)}
      </Text>
      <Text maxFontSizeMultiplier={DAY_MAX_SCALE} style={[font(800, 16), ink]}>
        {day.num}
      </Text>
      <View testID={day.hasMeals ? `food-day-dot-${day.day}` : undefined} style={[styles.dot, day.hasMeals && (selected ? { backgroundColor: colors.bg } : styles.dotOn)]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  // One line, never wraps: the row's parts have fixed widths and the title gives way (shrinks, then ellipsizes).
  pagerRow: { flexDirection: 'row', alignItems: 'center', columnGap: 4 },
  pager: { flexDirection: 'row', alignItems: 'center', flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: tapTarget.min },
  title: { flexShrink: 1, minWidth: 0 },
  right: { flexShrink: 0 },
  arrow: { minWidth: 36, minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.35 },
  // Filled slate pill (palette.primary / onPrimary), 7/12 padding (13 pt text), 44pt hit area via hitSlop; the slot keeps its width when hidden.
  todaySlot: { width: 72, justifyContent: 'center', minHeight: tapTarget.min },
  todayPill: { minHeight: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  strip: { flexDirection: 'row', padding: 5, gap: 0, borderRadius: 18 },
  day: { flex: 1, minHeight: tapTarget.min, paddingTop: 5, paddingBottom: 6, gap: 2, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  dow: { color: palette.text2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotOn: { backgroundColor: palette.success },
});
