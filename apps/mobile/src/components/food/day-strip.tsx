import { useRef } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import type { IsoDate, StripDay } from '@caltracker/shared';
import { palette, pressedOpacity } from '@/theme/theme';
import { painterCardStyle, tileBottomLine } from '@/components/ui/painter-style';
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { ChevronIcon } from '@/components/ui/icons';

/** Day pills stop growing here, so four still fit across a phone at the largest text sizes. */
const DAY_MAX_SCALE = 1.4;
/** A sideways swipe at least this far (points) moves a day. */
const SWIPE = 40;

/**
 * Four days, the last ending on the selected one (a small dot on today). The selected day is a filled primary pill.
 * A ● under a day with meals. The 44pt arrows and a sideways swipe move one day; the right arrow is off on today.
 */
export function DayStrip({
  days,
  selected,
  onPick,
  onEarlier,
  onLater,
}: {
  days: StripDay[];
  selected: IsoDate;
  onPick: (day: IsoDate) => void;
  /** One day back (null = at the oldest day). */
  onEarlier: (() => void) | null;
  /** One day forward (null = on today). */
  onLater: (() => void) | null;
}) {
  // The handlers change with the day, so the responder reads them through a ref.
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
    <View style={styles.row} testID="food-day-strip" {...swipe.panHandlers}>
      <Arrow direction="left" label="Earlier day" testID="food-older-day" disabled={onEarlier === null} onPress={() => onEarlier?.()} />
      <View style={[styles.row, styles.pills]}>
        {days.map((d) => (
          <DayButton key={d.day} day={d} selected={d.day === selected} onPress={() => onPick(d.day)} />
        ))}
      </View>
      <Arrow direction="right" label="Later day" testID="food-newer-day" disabled={onLater === null} onPress={() => onLater?.()} />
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
      style={({ pressed }) => [styles.arrow, disabled && styles.disabled, pressed && { opacity: pressedOpacity }]}
    >
      <ChevronIcon direction={direction} size={22} />
    </Pressable>
  );
}

function DayButton({ day, selected, onPress }: { day: StripDay; selected: boolean; onPress: () => void }) {
  const label = `${day.dow} ${day.num}${day.isToday ? ', today' : day.hasMeals ? ', meals logged' : ''}`;
  const ink = selected ? styles.onSelected : !day.hasMeals && !day.isToday ? styles.quiet : null;
  const { scheme, colors } = useTheme();
  const tile = painterCardStyle('tile', scheme);
  const bottom = tileBottomLine(scheme);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      testID={day.isToday ? 'food-day-today' : `food-day-${day.day}`}
      style={({ pressed }) => [
        styles.day,
        tile,
        { padding: 0, gap: 1, paddingVertical: 4, alignItems: 'center', justifyContent: 'center' },
        selected && { backgroundColor: colors.primary, borderColor: colors.primary },
        pressed && { opacity: pressedOpacity },
      ]}
    >
      <View testID={day.isToday ? 'food-today-dot' : undefined} style={[styles.todayDot, day.isToday && !selected && styles.todayDotOn]} />
      <Text maxFontSizeMultiplier={DAY_MAX_SCALE} style={[font(700, 12), ink]}>{day.dow}</Text>
      <Text maxFontSizeMultiplier={DAY_MAX_SCALE} style={[font(800, 18), ink]}>{day.num}</Text>
      <Text maxFontSizeMultiplier={DAY_MAX_SCALE} style={[font(800, 10), styles.mark, selected ? styles.onSelected : styles.pip]}>{day.hasMeals ? '●' : ''}</Text>
      {selected ? null : <View style={bottom.strip} pointerEvents="none" />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  pills: { flex: 1, gap: 6 },
  arrow: { minWidth: tapTarget.min, minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.3 },
  day: { flex: 1, minHeight: 60 },
  onSelected: { color: palette.onPrimary },
  pip: { color: palette.brand },
  todayDot: { width: 6, height: 6, borderRadius: 3 },
  todayDotOn: { backgroundColor: palette.primary },
  quiet: { color: palette.text2 },
  mark: { height: 12, lineHeight: 12 },
});
