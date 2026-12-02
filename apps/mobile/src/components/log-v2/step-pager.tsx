// Logger v2: a sideways swipe between steps (approved mock-up v16: "swiping is allowed both ways"). A native paging
// ScrollView (built in): [previous] [this step] [next]. A real swipe pages it (automation's swipe too), with the
// platform's own slide; landing on a neighbour moves there, then the pager re-centres on the new step. Only the part it
// wraps swipes (the superset strip, or a single exercise's header), so the set rows below keep their own half swipe.
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useLogLayout } from '@/lib/log-layout';
import { FitName } from './fit-name';
import { stripLanding, stripOffset, stripStartWidth } from '@/lib/strip-logic';
import { fontFamilyFor } from '@/theme/fonts';
import { palette } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.3);

/** The neighbour's page while swiping: a dimmed card with its name, where this step sits. */
function Peek({ name, width, inset }: { name: string; width: number; inset: number }) {
  const { logText: text, radius, space } = useTheme();
  return (
    <View style={{ width, paddingHorizontal: inset }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={[styles.peek, { borderRadius: radius.button, padding: space[3] }]}>
        <FitName name={name} fontSize={16} lineHeight={20} lines={2} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.peekName]} />
      </View>
    </View>
  );
}

export function StepPager({
  stepKey,
  prevName,
  nextName,
  onPrev,
  onNext,
  peekInset = 0,
  testID,
  children,
}: {
  /** Changes with the step: the pager re-centres. */
  stepKey: string;
  /** The step before / after (null: nothing that way, the pager stops). */
  prevName: string | null;
  nextName: string | null;
  onPrev: () => void;
  onNext: () => void;
  /** Side padding of the neighbour's dimmed card. */
  peekInset?: number;
  testID: string;
  children: ReactNode;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const layout = useLogLayout();
  // Drawn at once from the window (capped to the column); onLayout corrects it (a blank first frame otherwise).
  const [width, setWidth] = useState(() => stripStartWidth(windowWidth, layout.maxWidth));
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const hasPrev = prevName !== null;
  const hasNext = nextName !== null;
  const offset = stripOffset(width, hasPrev);
  const recentre = () => list.current?.scrollTo({ x: offset, animated: false });
  useEffect(() => {
    if (width > 0) list.current?.scrollTo({ x: offset, animated: false });
  }, [stepKey, width, offset, hasPrev, hasNext]);
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const way = stripLanding(e.nativeEvent.contentOffset.x, width, hasPrev, hasNext);
    if (way < 0) onPrev();
    else if (way > 0) onNext();
  };
  return (
    <View
      testID={testID}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - width) > 0.5) setWidth(w);
      }}
    >
      <ScrollView
        // A new width (first layout, rotation) remounts the pager, so its starting offset is right from the start.
        key={Math.round(width)}
        ref={list}
        testID={`${testID}-pager`}
        onLayout={recentre}
        onContentSizeChange={recentre}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEnabled={hasPrev || hasNext}
        contentOffset={{ x: offset, y: 0 }}
        onMomentumScrollEnd={onEnd}
        keyboardShouldPersistTaps="handled"
      >
        {hasPrev ? <Peek name={prevName} width={width} inset={peekInset} /> : null}
        <View style={{ width }}>{children}</View>
        {hasNext ? <Peek name={nextName} width={width} inset={peekInset} /> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  peek: { flex: 1, justifyContent: 'center', backgroundColor: palette.card, opacity: 0.6 },
  peekName: { color: palette.text, fontFamily: fontFamilyFor('sans', 700), textAlign: 'center' },
});
