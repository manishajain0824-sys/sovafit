// Logger v2: a superset's exercise strip (approved mock-up v16). One bigger card for the current exercise (picture,
// "A1 of 2", name, •••), with side cards peeking in from the SAME superset only (shared sideCards: no wrap-around; a
// 2-exercise superset shows only the next card on the right, 3 or more the previous on the left too). A sideways swipe
// moves a step either way (StepPager), also out of the superset. VoiceOver: the card is adjustable (swipe up / down).
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import type { SideCard } from '@caltracker/shared';
import { ChevronIcon } from '@/components/ui/icons';
import { ExerciseDot } from '@/components/ui/exercise-dot';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { isCompact, stripSizes, type StripSizes } from '@/lib/logger-v2-layout';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { FitName } from './fit-name';
import { MoreButton } from './more-button';
import { PlayBadge } from './play-badge';
import { StepPager } from './step-pager';

const MAX_FONT_SCALE = logMaxFontScale(1.3);

/** A side card: "R2" (its round), its colour number, ✓ once that round is ticked, and its name. */
function Side({ card, side, sizes, onPress }: { card: SideCard | null; side: 'left' | 'right'; sizes: StripSizes; onPress: () => void }) {
  const { logText: text, space } = useTheme();
  if (!card) return <View style={{ width: sizes.tabWidth }} />;
  const left = side === 'left';
  const dot = <ExerciseDot index={card.number - 1} accessible={false} sized={{ dot: 17, numeral: 10 }} />;
  const round = (
    <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.round]}>
      R{card.round}
    </Text>
  );
  const ok = card.done ? (
    <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.ok]}>
      ✓
    </Text>
  ) : null;
  return (
    <Pressable
      testID={left ? 'strip-prev' : 'strip-next'}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${left ? 'Back to' : 'Next:'} ${card.name}, round ${card.round}${card.done ? ', done' : ''}`}
      style={({ pressed }) => [styles.tab, { width: sizes.tabWidth, height: sizes.tab, paddingHorizontal: space[2], gap: 3 }, pressed && { opacity: pressedOpacity }]}
    >
      <View style={[styles.tabTop, !left && styles.tabTopRight]}>
        {left ? <ChevronIcon size={12} direction="left" /> : round}
        {dot}
        {left ? round : <ChevronIcon size={12} direction="right" />}
        {ok}
      </View>
      <FitName name={card.name} fontSize={11.5} lineHeight={13.5} lines={2} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.tabName, !left && styles.right]} />
    </Pressable>
  );
}

export function ExerciseStrip({
  stepKey,
  left,
  right,
  prevName,
  nextName,
  name,
  number,
  tag,
  detail,
  onPrev,
  onNext,
  onHowTo,
  onMore,
}: {
  stepKey: string;
  left: SideCard | null;
  right: SideCard | null;
  /** The step before / after on the whole path (the swipe), null at the ends. */
  prevName: string | null;
  nextName: string | null;
  name: string;
  /** Its place in the superset (1, 2, 3). */
  number: number;
  /** "A1 of 2". */
  tag: string;
  detail: ExerciseDetail | undefined;
  onPrev: () => void;
  onNext: () => void;
  /** The picture or the name: How to (video and steps). */
  onHowTo: () => void;
  /** •••: Swap exercise / + Add exercise; null hides it (read only). */
  onMore: (() => void) | null;
}) {
  const { logText: text, space, radius } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const compact = isCompact(windowWidth, windowHeight);
  const sizes = stripSizes(windowWidth, windowHeight);
  return (
    <View style={{ marginTop: compact ? space[2] : space[3] }}>
      <StepPager stepKey={stepKey} prevName={prevName} nextName={nextName} onPrev={onPrev} onNext={onNext} peekInset={sizes.tabWidth + sizes.gap} testID="exercise-strip">
        <View style={[styles.strip, { height: sizes.card, gap: sizes.gap }]}>
          <Side card={left} side="left" sizes={sizes} onPress={onPrev} />
          <View
            testID="strip-current"
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`${tag}, ${name}`}
            accessibilityHint="Swipe up or down to change exercise. Double tap for how to do it."
            accessibilityActions={[
              { name: 'increment', label: 'Next exercise' },
              { name: 'decrement', label: 'Previous exercise' },
              { name: 'activate', label: 'How to' },
            ]}
            onAccessibilityAction={(e) => {
              const a = e.nativeEvent.actionName;
              if (a === 'increment' && nextName !== null) onNext();
              else if (a === 'decrement' && prevName !== null) onPrev();
              else if (a === 'activate') onHowTo();
            }}
            style={[styles.card, { height: sizes.card, borderRadius: radius.button, gap: sizes.pad, paddingLeft: sizes.pad }]}
          >
            <View>
              <ExerciseThumb name={name} detail={detail} testID="strip-thumb" size={sizes.thumb} rounded={sizes.thumbRadius} onPress={onHowTo} />
              <PlayBadge />
              <View style={styles.thumbDot} pointerEvents="none">
                <ExerciseDot index={number - 1} accessible={false} sized={{ dot: 20, numeral: 11 }} />
              </View>
            </View>
            <Pressable onPress={onHowTo} style={styles.flex} accessible={false}>
              <Text testID="strip-current-tag" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.tag]}>
                {tag}
              </Text>
              <FitName
                testID="strip-current-name"
                name={name}
                fontSize={sizes.name}
                lineHeight={sizes.nameLine}
                lines={sizes.nameLines}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={[text('body'), styles.name]}
              />
            </Pressable>
            {onMore ? <MoreButton testID="strip-more" label={`More for ${name}: swap or add an exercise`} onPress={onMore} /> : <View style={{ width: space[2] }} />}
          </View>
          <Side card={right} side="right" sizes={sizes} onPress={onNext} />
        </View>
      </StepPager>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  tab: { justifyContent: 'center', backgroundColor: palette.card, borderWidth: 1, borderColor: palette.divider, borderRadius: 14, overflow: 'hidden' },
  tabTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tabTopRight: { justifyContent: 'flex-end' },
  tabName: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  right: { textAlign: 'right' },
  round: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700), fontSize: 11 },
  ok: { color: palette.successText, fontFamily: fontFamilyFor('sans', 800) },
  card: {
    flex: 1,
    minHeight: tapTarget.min,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.card,
    borderWidth: 1.5,
    borderColor: palette.selected,
  },
  thumbDot: { position: 'absolute', top: -6, left: -6 },
  tag: { color: palette.text2, fontFamily: fontFamilyFor('sans', 700), letterSpacing: 0.4 },
  name: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
});
