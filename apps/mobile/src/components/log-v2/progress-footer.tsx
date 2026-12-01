// Logger v2 (behind LOGGER_V2_ENABLED): the one progress cue at the bottom, for the WHOLE workout ("7 of 21 sets ·
// Superset A · Round 2 of 3"), with the copper Next button under it ("Next: …", or "Finish workout" on the last
// exercise). Replaces the current logger's dots, round dashes and pills.
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Divider } from '@/components/ui/divider';
import { useLogLayout } from '@/lib/log-layout';
import { isCompact } from '@/lib/logger-v2-layout';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.3);
const TRACK = 6;

export function ProgressFooter({
  count,
  context,
  fraction,
  nextLabel,
  onNext,
  bottomInset,
}: {
  /** "7 of 21 sets". */
  count: string;
  /** "Superset A · Round 2 of 3" or "Exercise 2 of 7". */
  context: string;
  /** 0 to 1. */
  fraction: number;
  /** "Next: Leg Curl" or "Finish workout"; null hides the button (read only). */
  nextLabel: string | null;
  onNext: () => void;
  bottomInset: number;
}) {
  const { logText: text, space, radius } = useTheme();
  const layout = useLogLayout();
  const { width, height } = useWindowDimensions();
  const compact = isCompact(width, height);
  const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  return (
    <View testID="progress-footer" style={[styles.footer, { paddingHorizontal: layout.gutter, paddingTop: compact ? space[2] : space[3], paddingBottom: bottomInset + space[2] }]}>
      <Divider edge="top" />
      <View style={[styles.column, { maxWidth: layout.maxWidth }]}>
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`${count}. ${context}`}
          accessibilityValue={{ min: 0, max: 100, now: pct }}
          style={{ marginHorizontal: space[1] }}
        >
          <View style={styles.line}>
            <Text testID="progress-count" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.count]}>
              {count}
            </Text>
            <Text testID="progress-context" maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('caption'), styles.context]}>
              {context}
            </Text>
          </View>
          <View style={[styles.track, { marginTop: space[2] }]}>
            <View style={[styles.meter, { width: `${pct}%` }]} />
          </View>
        </View>
        {nextLabel !== null ? (
          <Pressable
            testID="page-done"
            ph-label={nextLabel === 'Finish workout' ? 'log_finish_workout' : undefined}
            onPress={onNext}
            accessibilityRole="button"
            style={({ pressed }) => [styles.next, { minHeight: layout.box, borderRadius: radius.pill, marginTop: compact ? space[2] : space[3], paddingHorizontal: space[4] }, pressed && { opacity: pressedOpacity }]}
          >
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('button'), styles.onPrimary]}>
              {nextLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { alignItems: 'center', backgroundColor: palette.bg },
  column: { width: '100%' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  count: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  context: { flexShrink: 1, color: palette.text2, textAlign: 'right' },
  track: { height: TRACK, borderRadius: TRACK / 2, backgroundColor: palette.fill, overflow: 'hidden' },
  meter: { height: '100%', borderRadius: TRACK / 2, backgroundColor: palette.meter },
  next: { alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primary },
  onPrimary: { color: palette.onPrimary },
});
