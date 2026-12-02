// Logger v2: a single exercise's header (approved mock-up v16, Luis 1 Dec: singles stay like the classic screen).
// Picture and name (either opens How to: video and steps), Rest, "Last: …", and "•••" (Swap exercise / + Add
// exercise after this). A sideways swipe on it moves a step either way (StepPager).
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ExerciseThumb } from '@/components/log/exercise-thumb';
import type { ExerciseDetail } from '@/lib/exercise-detail';
import { stripSizes } from '@/lib/logger-v2-layout';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { FitName } from './fit-name';
import { MoreButton } from './more-button';
import { PlayBadge } from './play-badge';
import { StepPager } from './step-pager';

const MAX_FONT_SCALE = logMaxFontScale(1.3);

export function ClassicHeader({
  stepKey,
  name,
  detail,
  restLine,
  lastLine,
  prevName,
  nextName,
  onPrev,
  onNext,
  onHowTo,
  onMore,
}: {
  stepKey: string;
  name: string;
  detail: ExerciseDetail | undefined;
  /** "Rest 1:30", or null. */
  restLine: string | null;
  /** "Last: 55 lb × 10", or null. */
  lastLine: string | null;
  prevName: string | null;
  nextName: string | null;
  onPrev: () => void;
  onNext: () => void;
  onHowTo: () => void;
  onMore: (() => void) | null;
}) {
  const { logText: text, space } = useTheme();
  const { width, height } = useWindowDimensions();
  const sizes = stripSizes(width, height);
  return (
    <View style={{ marginTop: space[3] }}>
      <StepPager stepKey={stepKey} prevName={prevName} nextName={nextName} onPrev={onPrev} onNext={onNext} testID="classic-header">
        <View style={[styles.row, { gap: space[3] }]}>
          <View>
            <ExerciseThumb name={name} detail={detail} testID="classic-thumb" size={sizes.thumb} rounded={sizes.thumbRadius} onPress={onHowTo} />
            <PlayBadge />
          </View>
          <View style={styles.flex}>
            <Pressable testID="classic-name" onPress={onHowTo} accessibilityRole="button" accessibilityHint="How to: video and steps" style={({ pressed }) => pressed && { opacity: pressedOpacity }}>
              <FitName name={name} fontSize={sizes.name} lineHeight={sizes.nameLine} lines={3} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.name]} />
            </Pressable>
            {restLine ? (
              <Text testID="classic-rest" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.soft]}>
                {restLine}
              </Text>
            ) : null}
            {lastLine ? (
              <Text testID="classic-last" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.soft]}>
                {lastLine}
              </Text>
            ) : null}
          </View>
          {onMore ? <MoreButton testID="classic-more" label={`More for ${name}: swap or add an exercise`} onPress={onMore} /> : null}
        </View>
      </StepPager>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, gap: 2 },
  name: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  soft: { color: palette.text2 },
});
