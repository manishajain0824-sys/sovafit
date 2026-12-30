// Logger v2's bottom bar (approved mock-up v16).
// - A single exercise: a full-width "Next: <next exercise>" (or "Finish workout") button, "7 of 21 sets" under it.
// - A superset: a small Prev pill (left), a quiet "Skip superset" between (owner, 2 Dec 2026; on the last superset too,
//   where it finishes the workout: head coach, 3 Dec 2026), a Next pill (right), or "Finish workout" at the end. The
//   "7 of 21 done" count shows between only when there is no Skip (read only on the last superset).
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { tapTarget } from '@caltracker/design-tokens';
import { ChevronIcon } from '@/components/ui/icons';
import { Divider } from '@/components/ui/divider';
import { heroCtaStyle } from '@/components/ui/painter-logger';
import { useLargeText } from '@/lib/use-large-text';
import { useLogLayout } from '@/lib/log-layout';
import { isCompact, skipOnOwnRow } from '@/lib/logger-v2-layout';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pillFill, pressedOpacity, smallPrimary } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.3);

export function StepFooter({
  kind,
  done,
  total,
  nextLabel,
  nextHint,
  onNext,
  onPrev,
  onSkip = null,
  skipLabel = null,
  bottomInset,
}: {
  kind: 'single' | 'superset';
  done: number;
  total: number;
  /** Single: "Next: Leg Curl" / "Finish workout". Superset: "Next" / "Finish workout". Null hides it (read only). */
  nextLabel: string | null;
  /** What Next goes to, for VoiceOver ("Next: Toe Touchers, round 2"). */
  nextHint: string | null;
  onNext: () => void;
  /** Superset's Prev; null when there is no step before (shown disabled). */
  onPrev: (() => void) | null;
  /** Superset's Skip superset: to the next page's first step, or Finish workout on the last superset; null hides it
   *  (the count shows instead). */
  onSkip?: (() => void) | null;
  /** Where Skip goes, for VoiceOver ("Skip superset, go to Leg Curl" / "Skip superset, finish workout"). */
  skipLabel?: string | null;
  bottomInset: number;
}) {
  const { logText: text, space, radius, bigLabel, restyled, lift, scheme } = useTheme();
  const largeText = useLargeText();
  const { fontScale } = useWindowDimensions();
  const layout = useLogLayout();
  const { width, height } = useWindowDimensions();
  const compact = isCompact(width, height);
  const ownRow = skipOnOwnRow(fontScale, compact);
  const finish = nextLabel === 'Finish workout';
  const pad = { paddingHorizontal: layout.gutter, paddingTop: compact ? space[2] : space[3], paddingBottom: bottomInset + space[2] };
  if (kind === 'single') {
    return (
      <View testID="step-footer" style={[styles.footer, pad]}>
        <Divider edge="top" />
        <View style={[styles.column, { maxWidth: layout.maxWidth, gap: space[1] }]}>
          {nextLabel !== null ? (
            <Pressable
              testID="page-done"
              ph-label={finish ? 'log_finish_workout' : undefined}
              onPress={onNext}
              accessibilityRole="button"
              style={({ pressed }) => [styles.next, heroCtaStyle(scheme).box, { minHeight: layout.box, borderRadius: radius.pill, paddingHorizontal: space[4] }, pressed && { opacity: pressedOpacity }]}
            >
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={largeText ? 2 : 1} style={[text('button'), styles.onPrimary, bigLabel()]}>
                {nextLabel}
              </Text>
            </Pressable>
          ) : null}
          {total > 0 ? (
            <Text testID="progress-count" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('caption'), styles.count, styles.centre]}>
              {done} of {total} sets
            </Text>
          ) : null}
        </View>
      </View>
    );
  }
  const skipPill = onSkip ? (
          <View style={ownRow ? styles.midSlotStacked : styles.midSlot}>
            <Pressable
              testID="step-skip-superset"
              onPress={onSkip}
              accessibilityRole="button"
              accessibilityLabel={skipLabel ?? 'Skip superset'}
              style={({ pressed }) => [styles.pill, styles.skip, restyled && styles.whitePill, lift('outline'), { borderRadius: radius.pill, paddingHorizontal: compact ? space[2] : space[3] }, pressed && { opacity: pressedOpacity }]}
            >
              {/* Never cut the words ("Skip supe…"): narrow phones get less side padding first, large text gets 2 lines, shrinking is the last resort. */}
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={largeText ? 2 : 1} adjustsFontSizeToFit={!ownRow} minimumFontScale={0.8} style={[text('caption'), styles.skipText, ownRow && styles.centre]}>
                Skip superset
              </Text>
            </Pressable>
          </View>
  ) : null;
  return (
    <View testID="step-footer" style={[styles.footer, pad]}>
      <Divider edge="top" />
      {/* Largest text: no room for the words between Prev and Next, so Skip superset gets its own line above them. */}
      {onSkip && ownRow ? <View style={[styles.column, styles.skipRow, { maxWidth: layout.maxWidth }]}>{skipPill}</View> : null}
      <View style={[styles.column, styles.row, { maxWidth: layout.maxWidth, gap: space[2] }]}>
        <Pressable
          testID="step-prev"
          onPress={onPrev ?? undefined}
          disabled={onPrev === null}
          accessibilityRole="button"
          accessibilityLabel="Previous exercise"
          accessibilityState={{ disabled: onPrev === null }}
          style={({ pressed }) => [styles.pill, styles.prev, restyled && styles.whitePill, { borderRadius: radius.pill, paddingHorizontal: space[3] }, onPrev === null && styles.off, pressed && { opacity: pressedOpacity }]}
        >
          <ChevronIcon size={14} direction="left" />
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.prevText]}>
            Prev
          </Text>
        </Pressable>
        {onSkip && !ownRow ? (
          skipPill
        ) : onSkip || total === 0 ? (
          <View style={styles.mid} />
        ) : (
          <Text testID="progress-count" maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('caption'), styles.count, styles.mid]}>
            <Text style={styles.strong}>{done}</Text> of {total} done
          </Text>
        )}
        {nextLabel !== null ? (
          <Pressable
            testID={finish ? 'page-done' : 'step-next'}
            ph-label={finish ? 'log_finish_workout' : undefined}
            onPress={onNext}
            accessibilityRole="button"
            accessibilityLabel={finish ? 'Finish workout' : (nextHint ?? 'Next')}
            style={({ pressed }) => [styles.pill, styles.next, styles.nextSmall, { borderRadius: radius.pill, paddingHorizontal: space[3] }, pressed && { opacity: pressedOpacity }]}
          >
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('body'), styles.onPrimary, styles.strong, restyled && styles.onPrimary]}>
              {nextLabel}
            </Text>
            {finish ? null : <ChevronIcon size={14} direction="right" color={palette.onPrimary} />}
          </Pressable>
        ) : (
          <View style={styles.pillSpace} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { alignItems: 'center', backgroundColor: palette.bg },
  column: { width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center' },
  centre: { textAlign: 'center' },
  mid: { flex: 1, textAlign: 'center' },
  count: { color: palette.text2 },
  strong: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  next: { alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primary },
  onPrimary: { color: palette.onPrimary },
  // The small Next pill has a small label: burnt orange in the light-theme refresh (white 5.8 : 1); primary otherwise.
  nextSmall: { backgroundColor: smallPrimary },
  pill: { minHeight: tapTarget.min, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  prev: { borderWidth: 1.5, borderColor: palette.line },
  // Light-theme refresh: a white pill; dark: the chip charcoal.
  whitePill: { backgroundColor: pillFill },
  prevText: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  off: { opacity: 0.4 },
  // Skip superset: quieter than Next and Prev (no fill colour, no outline), on the sand fill.
  skipRow: { alignItems: 'center', paddingBottom: 8 },
  midSlotStacked: { alignItems: 'center' },
  midSlot: { flex: 1, alignItems: 'center' },
  skip: { backgroundColor: palette.fill, flexShrink: 1 },
  skipText: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  pillSpace: { width: 72 },
});
