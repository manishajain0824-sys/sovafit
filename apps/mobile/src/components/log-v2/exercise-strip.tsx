// Logger v2 (behind LOGGER_V2_ENABLED): the compact exercise strip at the top (Luis's direction, owner-approved
// mock-up). The current exercise is one card; the previous and next peek in from the screen's edges as small tabs. A
// sideways swipe moves between them, but only on the strip itself (built-in PanResponder): the set rows below keep
// their own half swipe, and a touch starting at the screen's left edge is left alone (the system's edge gesture).
import { useMemo, useRef } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import type { StripTab } from '@caltracker/shared';
import { ChevronIcon } from '@/components/ui/icons';
import { ExerciseDot } from '@/components/ui/exercise-dot';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import { useReduceMotion } from '@/components/ui/button';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.3);
const TAB_WIDTH = 72;
const CARD_HEIGHT = 76;
const TAB_HEIGHT = 62;
/** A swipe this far (or a quick flick) moves to the next or previous exercise. */
const SWIPE_DISTANCE = 56;
/** Touches starting this close to the screen's left edge belong to the system. */
const EDGE_GUARD = 24;
const SWIPE_START = 10;

function Tab({ tab, side, onPress }: { tab: StripTab | null; side: 'left' | 'right'; onPress: () => void }) {
  const { logText: text, space } = useTheme();
  if (!tab) return <View style={styles.tabSpace} />;
  const left = side === 'left';
  const dot = tab.number !== null ? <ExerciseDot index={tab.number - 1} accessible={false} sized={{ dot: 17, numeral: 10 }} /> : null;
  const done = tab.doneThisRound ? (
    <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.ok]}>
      ✓
    </Text>
  ) : null;
  return (
    <Pressable
      testID={left ? 'strip-prev' : 'strip-next'}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${left ? 'Previous' : 'Next'} exercise: ${tab.name}${tab.nextRound ? ', next round' : ''}${tab.doneThisRound ? ', done this round' : ''}`}
      style={({ pressed }) => [
        styles.tab,
        left ? styles.tabLeft : styles.tabRight,
        { paddingHorizontal: space[2], gap: 3 },
        pressed && { opacity: pressedOpacity },
      ]}
    >
      <View style={[styles.tabTop, !left && styles.tabTopRight]}>
        {left ? <ChevronIcon size={12} direction="left" /> : null}
        {left ? dot : done}
        {left ? done : dot}
        {left ? null : <ChevronIcon size={12} direction="right" />}
      </View>
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={2} style={[text('caption'), styles.tabName, !left && styles.right]}>
        {tab.name}
      </Text>
    </Pressable>
  );
}

export function ExerciseStrip({
  prev,
  current,
  next,
  detail,
  onPrev,
  onNext,
  onCurrent,
}: {
  prev: StripTab | null;
  current: StripTab;
  next: StripTab | null;
  /** The current exercise's photos (the card's picture). */
  detail: ExerciseDetail | undefined;
  onPrev: () => void;
  onNext: () => void;
  /** The current card: How to (the exercise's info and video). */
  onCurrent: () => void;
}) {
  const { logText: text, space, radius } = useTheme();
  const reduceMotion = useReduceMotion();
  const x = useRef(new Animated.Value(0)).current;
  const live = useRef({ prev, next, onPrev, onNext });
  live.current = { prev, next, onPrev, onNext };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.x0 > EDGE_GUARD && Math.abs(g.dx) > SWIPE_START && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderMove: (_e, g) => {
          const can = g.dx < 0 ? live.current.next : live.current.prev;
          // No exercise that way: a little give, then it springs back.
          x.setValue(can ? g.dx : g.dx / 4);
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_e, g) => {
          const goNext = (g.dx < -SWIPE_DISTANCE || g.vx < -0.6) && live.current.next !== null;
          const goPrev = (g.dx > SWIPE_DISTANCE || g.vx > 0.6) && live.current.prev !== null;
          if (goNext) live.current.onNext();
          else if (goPrev) live.current.onPrev();
          if (reduceMotion) x.setValue(0);
          else Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 0, speed: 18 }).start();
        },
        onPanResponderTerminate: () => x.setValue(0),
      }),
    [x, reduceMotion],
  );
  return (
    <View
      testID="exercise-strip"
      {...pan.panHandlers}
      accessibilityActions={[
        ...(next ? [{ name: 'increment', label: 'Next exercise' }] : []),
        ...(prev ? [{ name: 'decrement', label: 'Previous exercise' }] : []),
      ]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'increment' && next) onNext();
        if (e.nativeEvent.actionName === 'decrement' && prev) onPrev();
      }}
      style={[styles.strip, { gap: space[2], marginTop: space[3] }]}
    >
      <Tab tab={prev} side="left" onPress={onPrev} />
      <Animated.View style={[styles.flex, { transform: [{ translateX: x }] }]}>
        <Pressable
          testID="strip-current"
          onPress={onCurrent}
          accessibilityRole="button"
          accessibilityLabel={`${current.number !== null ? `Exercise ${current.number}, ` : ''}${current.name}`}
          accessibilityHint="How to do it"
          style={({ pressed }) => [styles.card, { borderRadius: radius.button, gap: space[2.5], paddingHorizontal: space[2.5] }, pressed && { opacity: pressedOpacity }]}
        >
          <View>
            <ExerciseThumb name={current.name} detail={detail} testID="strip-thumb" />
            {current.number !== null ? (
              <View style={styles.thumbDot}>
                <ExerciseDot index={current.number - 1} accessible={false} sized={{ dot: 20, numeral: 11 }} />
              </View>
            ) : null}
          </View>
          <Text testID="strip-current-name" maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={2} style={[text('body'), styles.name]}>
            {current.name}
          </Text>
        </Pressable>
      </Animated.View>
      <Tab tab={next} side="right" onPress={onNext} />
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'center', height: CARD_HEIGHT },
  flex: { flex: 1 },
  tabSpace: { width: TAB_WIDTH },
  tab: {
    width: TAB_WIDTH,
    height: TAB_HEIGHT,
    justifyContent: 'center',
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.divider,
    overflow: 'hidden',
  },
  // Flush with the screen's edges: only the inner corners are round.
  tabLeft: { borderLeftWidth: 0, borderTopRightRadius: 14, borderBottomRightRadius: 14 },
  tabRight: { borderRightWidth: 0, borderTopLeftRadius: 14, borderBottomLeftRadius: 14 },
  tabTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tabTopRight: { justifyContent: 'flex-end' },
  tabName: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700), fontSize: 11.5, lineHeight: 13.5 },
  right: { textAlign: 'right' },
  ok: { color: palette.successText, fontFamily: fontFamilyFor('sans', 800) },
  card: {
    height: CARD_HEIGHT,
    minHeight: tapTarget.min,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.card,
    borderWidth: 1.5,
    borderColor: palette.selected,
  },
  thumbDot: { position: 'absolute', top: -6, left: -6 },
  name: { flex: 1, color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
});
