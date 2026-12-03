import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import type { IsoDate, StripDay } from '@caltracker/shared';
import { chipOnFill, chipOnText, palette, pressedOpacity, tileFill } from '@/theme/theme';

/** Day chips stop growing here, so seven still fit across a phone at the largest text sizes. */
const DAY_MAX_SCALE = 1.4;
import { useTheme } from '@/theme/use-theme';
import { font } from './food-type';
import { ChevronIcon } from '@/components/ui/icons';

/**
 * Seven days, today last (a small blue dot on top). The selected day has a thick ink outline, as on Workouts. A ●
 * under a day with meals. The arrows page back a week at a time and forward again
 * up to the week ending today; no future day is ever shown.
 */
export function DayStrip({
  days,
  selected,
  title,
  onPick,
  onOlder,
  onNewer,
  canGoOlder,
}: {
  days: StripDay[];
  selected: IsoDate;
  title: string;
  onPick: (day: IsoDate) => void;
  onOlder: () => void;
  onNewer: (() => void) | null;
  canGoOlder: boolean;
}) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space[2] }}>
      <View style={styles.row}>
        <Arrow direction="left" label="Earlier week" testID="food-older-week" disabled={!canGoOlder} onPress={onOlder} />
        <Text style={[font(700, 14), styles.title]} testID="food-week-title">
          {title}
        </Text>
        <Arrow direction="right" label="Later week" testID="food-newer-week" disabled={onNewer === null} onPress={() => onNewer?.()} />
      </View>
      <View style={[styles.row, { gap: 6 }]}>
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
      style={({ pressed }) => [styles.arrow, disabled && styles.disabled, pressed && { opacity: pressedOpacity }]}
    >
      <ChevronIcon direction={direction} size={22} />
    </Pressable>
  );
}

function DayButton({ day, selected, onPress }: { day: StripDay; selected: boolean; onPress: () => void }) {
  const label = `${day.dow} ${day.num}${day.isToday ? ', today' : day.hasMeals ? ', meals logged' : ''}`;
  const ink = selected ? styles.onSelected : !day.hasMeals && !day.isToday ? styles.quiet : null;
  const { lift, darkRefresh } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      testID={day.isToday ? 'food-day-today' : `food-day-${day.day}`}
      style={({ pressed }) => [
        styles.day,
        selected ? styles.daySelected : styles.dayEmpty,
        // Dark-theme refresh: the selected day is the copper tint with a copper hairline (no shadow).
        lift(selected ? (darkRefresh ? 'segment' : 'feature') : 'card'),
        pressed && { opacity: pressedOpacity },
      ]}
    >
      <View testID={day.isToday ? 'food-today-dot' : undefined} style={[styles.todayDot, day.isToday && !selected && styles.todayDotOn]} />
      <Text maxFontSizeMultiplier={DAY_MAX_SCALE} style={[font(700, 12), ink]}>{day.dow}</Text>
      <Text maxFontSizeMultiplier={DAY_MAX_SCALE} style={[font(800, 18), ink]}>{day.num}</Text>
      <Text maxFontSizeMultiplier={DAY_MAX_SCALE} style={[font(800, 10), styles.mark, selected ? styles.onSelected : styles.pip]}>{day.hasMeals ? '●' : ''}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, textAlign: 'center' },
  arrow: { minWidth: tapTarget.min, minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.3 },
  day: { flex: 1, minHeight: 66, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 1, paddingVertical: 4 },
  // Light-theme refresh: white, lifted tiles (elevatedFill is the card colour otherwise).
  dayEmpty: { backgroundColor: tileFill },
  // Selected: the solid ink (dark: ivory) tile, the same as the Workouts strip (TH3–TH4).
  daySelected: { backgroundColor: chipOnFill },
  onSelected: { color: chipOnText },
  pip: { color: palette.brand },
  todayDot: { width: 6, height: 6, borderRadius: 3 },
  todayDotOn: { backgroundColor: palette.text },
  quiet: { color: palette.text2 },
  mark: { height: 14, lineHeight: 14 },
});
