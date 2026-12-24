import { useEffect, useRef, useState, type RefObject } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { shadow, tapTarget } from '@caltracker/design-tokens';
import type { IsoDate } from '@caltracker/shared';
import { moveOptionDate, swapDayWidth, type DayMoveOption } from '@/lib/day-swap-logic';
import { DRAG_HOLD_MS, type Measurable } from '@/lib/day-drag';
import { useDayDrag } from '@/lib/use-day-drag';
import type { SwapCalendarDay } from '@/lib/workouts-plan';
import { useReduceMotion } from '@/components/ui/button';
import { liftedShadow, nextRowFill, palette, pressedOpacity, sheetFill } from '@/theme/theme';
import { fontFamilyFor } from '@/theme/fonts';
import { useTheme } from '@/theme/use-theme';

/** How long a day takes to slide back to its place. */
const RETURN_MS = 220;

/**
 * Holding and dragging the Swap page's days (day-drag.ts, as the week strip). Kept by the page itself, not the rows: the
 * page locks its scrolling and closing while `lifted`, and closing it ends the drag.
 */
export function useSwapDaysDrag({
  open,
  days,
  bounds,
  canLift,
  canDrop,
  onLift,
  onTrade,
  checkOn,
}: {
  /** The page is open. */
  open: boolean;
  days: readonly SwapCalendarDay[];
  /** The part of the page above the bottom button. */
  bounds: RefObject<Measurable | null>;
  canLift: (day: IsoDate) => boolean;
  canDrop: (from: IsoDate, to: IsoDate) => boolean;
  /** A day was picked up. */
  onLift: () => void;
  onTrade: (from: IsoDate, to: IsoDate) => void;
  /** Changes when the days or what may move were read again. */
  checkOn: unknown;
}) {
  const reduceMotion = useReduceMotion();
  const offset = useRef(new Animated.ValueXY()).current;
  // The day sliding back to its place (still drawn on top of the others).
  const [returning, setReturning] = useState<IsoDate | null>(null);
  const drag = useDayDrag({
    days: () => days.map((d) => d.date),
    bounds: () => bounds.current,
    canLift: (d) => open && canLift(d),
    canDrop: (a, b) => open && canDrop(a, b),
    onMove: (x, y) => offset.setValue({ x, y }),
    onReturn: (d) => {
      if (reduceMotion) return offset.setValue({ x: 0, y: 0 });
      setReturning(d);
      Animated.timing(offset, { toValue: { x: 0, y: 0 }, duration: RETURN_MS, easing: Easing.out((t: number) => Easing.ease(t)), useNativeDriver: true }).start(
        ({ finished }) => finished && setReturning(null),
      );
    },
    onDrop: (a, b) => {
      offset.setValue({ x: 0, y: 0 });
      onTrade(a, b);
    },
  });
  const { cancel, refresh, pickUp } = drag;
  useEffect(() => {
    if (!open) cancel();
  }, [open, cancel]);
  useEffect(refresh, [checkOn, refresh]);
  return {
    ...drag,
    lifted: drag.from !== null,
    offset,
    returning,
    pickUp: (d: IsoDate) => {
      offset.stopAnimation();
      offset.setValue({ x: 0, y: 0 });
      setReturning(null);
      if (open && canLift(d)) onLift();
      pickUp(d);
    },
  };
}

/** The Swap page's coming days: raised rows can be held and dragged onto each other, the rest is plain text. */
export function SwapDays({
  days,
  raised,
  pickable,
  picked,
  busy,
  drag,
  actions,
  onPick,
  onTrade,
  swapped,
}: {
  days: readonly SwapCalendarDay[];
  raised: readonly IsoDate[];
  /** The raised days a tap picks, to trade with today. */
  pickable: readonly IsoDate[];
  picked: IsoDate | null;
  /** A trade or a swap is on its way: nothing can be picked. */
  busy: boolean;
  drag: ReturnType<typeof useSwapDaysDrag>;
  /** A swap was made since the page opened: today no longer says "Swapping" (drawing v7). */
  swapped: boolean;
  /** What dragging does, for a screen reader ("Swap with Fri"), per raised day. */
  actions: (day: IsoDate) => DayMoveOption[];
  onPick: (day: IsoDate) => void;
  onTrade: (from: IsoDate, to: IsoDate) => void;
}) {
  const { text, space, radius, scheme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const small = { boxShadow: shadow.sm[scheme] };
  const large = { boxShadow: liftedShadow[scheme] };
  return (
    <View {...drag.panHandlers} style={[styles.calendar, { borderRadius: radius.input, padding: space[2], gap: space[1] }]}>
      {days.map((d) => {
        const up = raised.includes(d.date);
        const rest = d.names.length === 0;
        const lifted = drag.from === d.date;
        const onTop = lifted || drag.returning === d.date;
        const label = `${d.label}, ${rest ? 'rest' : d.names.join(', ')}${d.swapping && !swapped && !rest ? ', the workout you are swapping' : ''}`;
        const words = (
          <>
            <Text style={[text('caption'), styles.bold, styles.day, { width: swapDayWidth(fontScale) }, up && styles.ink]}>{d.label}</Text>
            <Text style={[text('body'), styles.flex, rest && !up && styles.muted, (d.swapping || (up && !rest)) && styles.bold]} numberOfLines={2}>
              {rest ? 'Rest' : d.names.join(' · ')}
            </Text>
            {d.swapping && !swapped ? <Text style={[text('caption'), styles.bold, styles.tag]}>Swapping</Text> : null}
          </>
        );
        if (!up) {
          return (
            <View
              key={d.date}
              testID={`swap-day-${d.date}`}
              accessible
              accessibilityLabel={label}
              style={[styles.row, styles.flat, d.swapping && styles.now, { borderRadius: radius.input, paddingHorizontal: space[2], gap: space[2] }]}
            >
              {words}
            </View>
          );
        }
        const canPick = pickable.includes(d.date);
        const on = picked === d.date;
        const moves = busy ? [] : actions(d.date);
        return (
          <Animated.View key={d.date} style={[styles.raisedPlace, onTop && styles.onTop, onTop && { transform: drag.offset.getTranslateTransform() }]}>
            <Pressable
              ref={drag.chipRef(d.date)}
              testID={`swap-day-${d.date}`}
              onPress={canPick ? () => onPick(d.date) : undefined}
              onLongPress={() => drag.pickUp(d.date)}
              onPressOut={drag.letGo}
              delayLongPress={DRAG_HOLD_MS}
              disabled={busy}
              accessibilityRole={canPick ? 'radio' : 'text'}
              accessibilityLabel={label}
              accessibilityState={canPick ? { selected: on, checked: on, disabled: busy } : undefined}
              accessibilityActions={moves.length > 0 ? moves.map(({ name, label: l }) => ({ name, label: l })) : undefined}
              onAccessibilityAction={(e) => {
                const to = moveOptionDate(e.nativeEvent.actionName);
                if (to) onTrade(d.date, to);
              }}
              style={({ pressed }) => [
                styles.row,
                styles.raised,
                { borderRadius: radius.input, gap: space[2] },
                small,
                d.swapping && styles.now,
                pressed && !lifted && styles.pressed,
                on && [styles.accent, styles.picked],
                lifted && [styles.accent, large],
                drag.over === d.date && styles.target,
              ]}
            >
              {words}
            </Pressable>
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  muted: { color: palette.text2 },
  ink: { color: palette.text },
  bold: { fontFamily: fontFamilyFor('sans', 700) },
  pressed: { opacity: pressedOpacity },
  calendar: { backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider },
  day: { color: palette.text2 },
  tag: { color: palette.copperText },
  flat: { minHeight: 36, paddingVertical: 4 },
  now: { backgroundColor: palette.fill },
  raisedPlace: { marginBottom: 4 },
  onTop: { zIndex: 3, elevation: 3 },
  // 7 pt + the 1 pt border = the flat rows' 8, so the words line up; 6 + 2 with the accent border.
  raised: { minHeight: tapTarget.min, paddingVertical: 4, paddingHorizontal: 7, borderWidth: 1, borderColor: palette.line, backgroundColor: sheetFill },
  accent: { borderWidth: 2, borderColor: palette.primary, paddingVertical: 3, paddingHorizontal: 6 },
  picked: { backgroundColor: nextRowFill },
  target: { outlineWidth: 2, outlineColor: palette.text, outlineOffset: 1, outlineStyle: 'solid' },
});
