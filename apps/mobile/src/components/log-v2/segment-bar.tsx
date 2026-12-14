// Logger v2: the History | Notes bar above the Sets card (approved mock-up v16), the same on single exercises and
// supersets. History: the last sessions (chart, sets, notes, "Use these numbers"). Notes: past notes for the exercise
// and today's note to the coach (a small dot when there is one). Between them, the small stopwatch (coach, 8 Dec) and the set timer (Luis #72); History and Notes are icon only (owner, 14 Dec).
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { tapTarget } from '@caltracker/design-tokens';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pillFill, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.3);

function Icon({ d }: { d: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={palette.text2} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
      <Path d={d} />
    </Svg>
  );
}

function Segment({ testID, title, hint, icon, dot = false, iconOnly = false, onPress }: { testID: string; title: string; hint: string; icon: string; dot?: boolean; iconOnly?: boolean; onPress: () => void }) {
  const { logText: text, radius, lift, darkRefresh } = useTheme();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={dot ? `${title}, has a note` : title}
      accessibilityHint={hint}
      style={({ pressed }) => [styles.seg, iconOnly && styles.segIcon, { borderRadius: radius.pill - 2 }, darkRefresh ? [styles.segPill, lift('button')] : lift('outline'), pressed && { opacity: pressedOpacity }]}
    >
      <Icon d={icon} />
      {iconOnly ? null : (
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.label]}>
          {title}
        </Text>
      )}
      {dot ? <View testID={`${testID}-dot`} style={styles.dot} /> : null}
    </Pressable>
  );
}

export function SegmentBar({
  name,
  hasNote,
  onHistory,
  onNotes,
  middle = null,
}: {
  name: string;
  /** This exercise has a note today (a small dot on Notes). */
  hasNote: boolean;
  onHistory: () => void;
  onNotes: (() => void) | null;
  /** Drawn between History and Notes at its own width (the stopwatch); null: none. */
  middle?: ReactNode;
}) {
  const { space, radius, darkRefresh } = useTheme();
  return (
    <View style={[styles.bar, { borderRadius: radius.pill, padding: 3, gap: 3, marginTop: space[3] }, darkRefresh && [styles.barOpen, { gap: space[2] }]]}>
      <Segment testID="seg-history" title="History" iconOnly hint={`Last sessions for ${name}`} icon="M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 8v4l3 2" onPress={onHistory} />
      {middle}
      {onNotes ? (
        <Segment testID="seg-notes" title="Notes" iconOnly hint={`A note to your coach about ${name}`} icon="M4 5h16v11H9l-5 4zM8 9h8M8 12h5" dot={hasNote} onPress={onNotes} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: palette.fill },
  // Icon only (Luis #72): a square-ish pill, so the stopwatch and timer get the room.
  segIcon: { flex: 0, width: tapTarget.min + 8 },
  seg: { flex: 1, minHeight: tapTarget.min - 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: palette.card },
  // The dark refresh (approved mockup): two standard secondary pills (charcoal, 1 px #4A423B edge) on the page, no
  // capsule round them (the darker pills inside a lighter capsule read inverted).
  barOpen: { backgroundColor: 'transparent', padding: 0 },
  segPill: { backgroundColor: pillFill },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.primary },
  label: { color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
});
