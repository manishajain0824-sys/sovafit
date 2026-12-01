// Logger v2 (behind LOGGER_V2_ENABLED): the compact exercise strip at the top (Luis's direction, owner-approved
// mock-up). The current exercise is one card; the previous and next peek in from the screen's edges as small tabs. A
// sideways swipe moves between them, but only on the strip itself: a native paging ScrollView (built in), so a real
// swipe pages it; the set rows below keep their own half swipe. VoiceOver: the card is adjustable (swipe up / down).
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import type { StripTab } from '@caltracker/shared';
import { ChevronIcon } from '@/components/ui/icons';
import { ExerciseDot } from '@/components/ui/exercise-dot';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { useLogLayout } from '@/lib/log-layout';
import { isCompact, stripSizes, type StripSizes } from '@/lib/logger-v2-layout';
import { stripLanding, stripOffset, stripStartWidth } from '@/lib/strip-logic';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.3);

function Tab({ tab, side, flush, sizes, onPress }: { tab: StripTab | null; side: 'left' | 'right'; flush: boolean; sizes: StripSizes; onPress: () => void }) {
  const { logText: text, space } = useTheme();
  if (!tab) return <View style={{ width: sizes.tabWidth }} />;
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
        { width: sizes.tabWidth, height: sizes.tab },
        flush ? (left ? styles.tabLeft : styles.tabRight) : styles.tabWhole,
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

/** A neighbour's card while the strip is being swiped: where the current card sits, with that exercise's name. */
function PeekCard({ tab, width, height, sizes }: { tab: StripTab; width: number; height: number; sizes: StripSizes }) {
  const { logText: text, radius } = useTheme();
  return (
    <View style={{ width, height, paddingHorizontal: sizes.tabWidth + sizes.gap, justifyContent: 'center' }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={[styles.card, { height, borderRadius: radius.button, gap: sizes.pad, paddingHorizontal: sizes.pad }, styles.peek]}>
        {tab.number !== null ? <ExerciseDot index={tab.number - 1} accessible={false} sized={{ dot: 20, numeral: 11 }} /> : null}
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={sizes.nameLines} style={[text('body'), styles.name, { fontSize: sizes.name, lineHeight: sizes.nameLine }]}>
          {tab.name}
        </Text>
      </View>
    </View>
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
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  // iPhone SE: a shorter strip (the mock-up's SE sizes), so the sets below fit without scrolling.
  const compact = isCompact(windowWidth, windowHeight);
  const sizes = stripSizes(windowWidth, windowHeight);
  const cardHeight = sizes.card;
  const layout = useLogLayout();
  // Drawn at once from the window (capped to the column); onLayout corrects it. Starting at 0 left the strip blank on
  // the first open after Start on iPhone 17 and iPad (Fable device review, round 2).
  const [width, setWidth] = useState(() => stripStartWidth(windowWidth, layout.maxWidth));
  // On a phone the tabs sit flush with the screen's edges; in a narrower centred column (iPad) they are whole pills.
  const flush = width >= windowWidth - 1;
  // A native paging ScrollView (built in): [previous] [current] [next]. A real swipe pages it (and automation's swipe
  // too); landing on a neighbour moves there, then the strip re-centres on the new current exercise.
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = stripOffset(width, prev !== null);
  const key = `${current.blockIndex}:${current.exerciseIndex}:${prev ? 1 : 0}:${next ? 1 : 0}`;
  const recentre = () => list.current?.scrollTo({ x: offset, animated: false });
  useEffect(() => {
    if (width > 0) list.current?.scrollTo({ x: offset, animated: false });
  }, [key, width, offset]);
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const way = stripLanding(e.nativeEvent.contentOffset.x, width, prev !== null, next !== null);
    if (way < 0) onPrev();
    else if (way > 0) onNext();
  };
  const strip = (
    <View style={[styles.strip, { width, height: cardHeight, gap: sizes.gap }]}>
      <Tab tab={prev} side="left" flush={flush} sizes={sizes} onPress={onPrev} />
      <View style={styles.flex}>
        <Pressable
          testID="strip-current"
          onPress={onCurrent}
          // VoiceOver: swipe up / down for the next / previous exercise (adjustable), double tap for How to.
          accessibilityRole="adjustable"
          accessibilityLabel={`${current.number !== null ? `Exercise ${current.number}, ` : ''}${current.name}`}
          accessibilityHint="Swipe up or down to change exercise. Double tap for how to do it."
          accessibilityActions={[
            { name: 'increment', label: 'Next exercise' },
            { name: 'decrement', label: 'Previous exercise' },
            { name: 'activate', label: 'How to' },
          ]}
          onAccessibilityAction={(e) => {
            const name = e.nativeEvent.actionName;
            if (name === 'increment' && next) onNext();
            else if (name === 'decrement' && prev) onPrev();
            else if (name === 'activate') onCurrent();
          }}
          style={({ pressed }) => [styles.card, { height: cardHeight, borderRadius: radius.button, gap: sizes.pad, paddingHorizontal: sizes.pad }, pressed && { opacity: pressedOpacity }]}
        >
          <View>
            <ExerciseThumb name={current.name} detail={detail} testID="strip-thumb" size={sizes.thumb} rounded={sizes.thumbRadius} />
            {current.number !== null ? (
              <View style={styles.thumbDot}>
                <ExerciseDot index={current.number - 1} accessible={false} sized={{ dot: 20, numeral: 11 }} />
              </View>
            ) : null}
          </View>
          <Text
            testID="strip-current-name"
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            numberOfLines={sizes.nameLines}
            style={[text('body'), styles.name, { fontSize: sizes.name, lineHeight: sizes.nameLine }]}
          >
            {current.name}
          </Text>
        </Pressable>
      </View>
      <Tab tab={next} side="right" flush={flush} sizes={sizes} onPress={onNext} />
    </View>
  );
  return (
    <View
      testID="exercise-strip"
      style={{ marginTop: compact ? space[2] : space[3], height: cardHeight }}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - width) > 0.5) setWidth(w);
      }}
    >
      {width > 0 ? (
        <ScrollView
          // A new width (first layout, rotation) remounts the pager, so its starting offset is right from the start.
          key={Math.round(width)}
          ref={list}
          testID="exercise-strip-pager"
          style={{ height: cardHeight }}
          onLayout={recentre}
          onContentSizeChange={recentre}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEnabled={prev !== null || next !== null}
          contentOffset={{ x: offset, y: 0 }}
          onMomentumScrollEnd={onEnd}
          keyboardShouldPersistTaps="handled"
        >
          {prev ? <PeekCard tab={prev} width={width} height={cardHeight} sizes={sizes} /> : null}
          {strip}
          {next ? <PeekCard tab={next} width={width} height={cardHeight} sizes={sizes} /> : null}
        </ScrollView>
      ) : (
        <View style={{ height: cardHeight }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  tab: {
    justifyContent: 'center',
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.divider,
    overflow: 'hidden',
  },
  // Flush with the screen's edges: only the inner corners are round.
  tabWhole: { borderRadius: 14 },
  peek: { opacity: 0.6 },
  tabLeft: { borderLeftWidth: 0, borderTopRightRadius: 14, borderBottomRightRadius: 14 },
  tabRight: { borderRightWidth: 0, borderTopLeftRadius: 14, borderBottomLeftRadius: 14 },
  tabTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tabTopRight: { justifyContent: 'flex-end' },
  tabName: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700), fontSize: 11.5, lineHeight: 13.5 },
  right: { textAlign: 'right' },
  ok: { color: palette.successText, fontFamily: fontFamilyFor('sans', 800) },
  card: {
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
