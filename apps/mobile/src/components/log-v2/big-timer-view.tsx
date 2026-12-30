// Logger v2: the full-screen stopwatch / countdown (MJ, 19 Dec). The tool row is icons only; tapping the stopwatch or the
// timer opens this: a very large time, big start/pause/stop and reset buttons and a big close. The time itself is kept by
// the pages screen (stopwatch) and the set timer, so closing this never stops it.
// Stopwatch laps (MJ, 28 Dec 2026; feedback/2026-12-28-stopwatch-laps): `side` puts a second button left of the main
// one (Lap, or Reset while paused) and `laps` draws the lap list in a hero card under the time, which moves up. The
// Timer passes neither, so it is drawn exactly as before.
import { memo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { tapTarget } from '@caltracker/design-tokens';
import { Modal } from '@/components/ui/app-modal';
import { Button, Card, Divider } from '@/components/ui';
import type { LapRow } from '@/lib/stopwatch';
import { presetLabel } from '@/lib/time-wheel';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.3);
/** The time's size (pt); it shrinks to fit one line only on very large text. */
export const BIG_TIME_SIZE = 88;
/** The lap list's Time and Total columns (pt): "1:01:01" fits; at large text a number shrinks to its column, never cut. */
const LAP_NUMBER_WIDTH = 92;

function LapCell({ children, style }: { children: string; style: StyleProp<TextStyle> }) {
  return (
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} maxFontSizeMultiplier={MAX_FONT_SCALE} style={style}>
      {children}
    </Text>
  );
}

/** The same row on screen: a finished lap never changes, so only the lap being timed is drawn again as it counts. */
function sameLapLine({ row: a }: { row: LapRow }, { row: b }: { row: LapRow }): boolean {
  return a.n === b.n && a.time === b.time && a.total === b.total && a.current === b.current && a.spoken === b.spoken;
}

/**
 * One lap: "Lap 4 | 0:14 | 2:31". The lap being timed is in the accent colour; VoiceOver reads the row as one line.
 * Memo: the view is drawn again four times a second while it runs, and only the counting row has anything new.
 */
const LapLine = memo(function LapLine({ row }: { row: LapRow }) {
  return (
    <View testID={`lap-row-${row.n}`} accessible accessibilityLabel={row.spoken} style={styles.lapRow}>
      <Divider edge="top" />
      <LapCell style={[styles.lapName, row.current && styles.lapNow]}>{`Lap ${row.n}`}</LapCell>
      <LapCell style={[styles.lapNumber, styles.lapTime, row.current && styles.lapNow]}>{row.time}</LapCell>
      <LapCell style={[styles.lapNumber, styles.lapTotal]}>{row.total}</LapCell>
    </View>
  );
}, sameLapLine);
const lapKey = (row: LapRow): string => String(row.n);
const renderLap = ({ item }: { item: LapRow }) => <LapLine row={item} />;

export function BigTimerView({
  visible,
  title,
  time,
  running,
  primaryLabel,
  onPrimary,
  resetLabel = null,
  onReset = null,
  presets = null,
  side = null,
  laps = null,
  onClose,
  testID,
}: {
  visible: boolean;
  title: string;
  time: string;
  running: boolean;
  primaryLabel: string;
  onPrimary: () => void;
  /** null: no reset button right now. */
  resetLabel?: string | null;
  onReset?: (() => void) | null;
  /** Time options shown under the time (seconds); a tap picks one. null: none (the stopwatch). */
  presets?: { seconds: readonly number[]; selected: number | null; onPick: (seconds: number) => void } | null;
  /**
   * Stopwatch: a second button LEFT of the main one, side by side; `id` ends its testID ("lap", "reset"). null: none.
   * `stacked` (large text, where two labels no longer fit one row): under the main one instead, both full width.
   */
  side?: { id: string; label: string; onPress: () => void; stacked?: boolean } | null;
  /** Stopwatch: the lap list, newest first. null or empty: none, and the time stays centred. */
  laps?: readonly LapRow[] | null;
  onClose: () => void;
  testID: string;
}) {
  const { logText: text, space } = useTheme();
  const hasLaps = !!laps && laps.length > 0;
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView testID={testID} style={styles.fill} edges={['top', 'bottom', 'left', 'right']}>
        <View style={[styles.header, { paddingHorizontal: space[4] }]}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('sectionHeading'), styles.title]}>
            {title}
          </Text>
          <Pressable
            testID={`${testID}-close`}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            accessibilityHint="The timer keeps running"
            hitSlop={8}
            style={({ pressed }) => [styles.close, pressed && { opacity: pressedOpacity }]}
          >
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('button'), styles.closeText]}>
              Close
            </Text>
          </Pressable>
        </View>
        <View style={hasLaps ? styles.top : styles.center}>
          <Text
            testID={`${testID}-time`}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.4}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            accessibilityRole="timer"
            accessibilityLabel={`${title}, ${time}${running ? ', running' : ''}`}
            style={[styles.time, running && styles.timeRunning]}
          >
            {time}
          </Text>
        </View>
        {hasLaps ? (
          <Card variant="hero" testID={`${testID}-laps`} style={[styles.lapCard, { marginHorizontal: space[4] }]}>
            <View style={styles.lapHead}>
              <LapCell style={[styles.lapHeadText, styles.lapHeadName]}>Laps</LapCell>
              <LapCell style={[styles.lapHeadText, styles.lapNumber]}>Time</LapCell>
              <LapCell style={[styles.lapHeadText, styles.lapNumber]}>Total</LapCell>
            </View>
            {/* The list scrolls inside the card; the time above and the buttons below stay put. */}
            <FlatList testID={`${testID}-lap-list`} data={laps} keyExtractor={lapKey} renderItem={renderLap} style={styles.lapList} />
          </Card>
        ) : null}
        {presets ? (
          <View style={[styles.presets, { paddingHorizontal: space[4], gap: space[2] }]} accessibilityLabel="Timer length">
            {presets.seconds.map((s) => {
              const on = presets.selected === s;
              return (
                <Pressable
                  key={s}
                  testID={`${testID}-preset-${s}`}
                  onPress={() => presets.onPick(s)}
                  accessibilityRole="button"
                  accessibilityLabel={`Start ${presetLabel(s)}`}
                  accessibilityState={{ selected: on }}
                  style={({ pressed }) => [styles.preset, on && styles.presetOn, pressed && { opacity: pressedOpacity }]}
                >
                  {on ? <View pointerEvents="none" style={styles.presetTint} /> : null}
                  <Text maxFontSizeMultiplier={MAX_FONT_SCALE} numberOfLines={1} style={[text('body'), styles.presetText, on && styles.presetTextOn]}>
                    {presetLabel(s)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {side && !side.stacked ? (
          <View style={[styles.sideBySide, { padding: space[4], gap: space[3] }]}>
            <View style={styles.half}>
              <Button testID={`${testID}-${side.id}`} title={side.label} size="logging" variant="secondary" onPress={side.onPress} />
            </View>
            <View style={styles.half}>
              <Button testID={`${testID}-primary`} title={primaryLabel} size="logging" onPress={onPrimary} />
            </View>
          </View>
        ) : (
          <View style={[styles.actions, { padding: space[4], gap: space[3] }]}>
            <Button testID={`${testID}-primary`} title={primaryLabel} size="logging" onPress={onPrimary} />
            {side ? <Button testID={`${testID}-${side.id}`} title={side.label} size="logging" variant="secondary" onPress={side.onPress} /> : null}
            {resetLabel && onReset ? <Button testID={`${testID}-reset`} title={resetLabel} size="logging" variant="secondary" onPress={onReset} /> : null}
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: tapTarget.min + 8 },
  title: { color: palette.text, flexShrink: 1 },
  close: { minWidth: tapTarget.min + 12, minHeight: tapTarget.min + 4, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: palette.copperText },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  time: { width: '100%', textAlign: 'center', fontSize: BIG_TIME_SIZE, lineHeight: BIG_TIME_SIZE * 1.15, color: palette.text, fontFamily: fontFamilyFor('sans', 700), fontVariant: ['tabular-nums'] },
  timeRunning: { color: palette.copperText },
  presets: { flexDirection: 'row', flexWrap: 'wrap' },
  // Three to a row (the same pills as the time picker's presets).
  preset: { flexBasis: '31%', flexGrow: 1, minHeight: tapTarget.min + 4, borderRadius: 16, borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  presetOn: { borderColor: palette.primary },
  presetTint: { ...StyleSheet.absoluteFill, backgroundColor: palette.primary, opacity: 0.25 },
  presetText: { color: palette.text, textAlign: 'center' },
  presetTextOn: { fontFamily: fontFamilyFor('sans', 800) },
  actions: {},
  // With laps the time sits at the top and the card takes the room under it.
  top: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingTop: 20, paddingBottom: 24 },
  lapCard: { flex: 1, minHeight: 0, gap: 0, paddingTop: 14, paddingHorizontal: 16, paddingBottom: 0 },
  lapHead: { flexDirection: 'row', alignItems: 'center', minHeight: 30 },
  lapHeadText: { fontSize: 13, color: palette.text2, fontFamily: fontFamilyFor('sans', 700) },
  // Only the width of a row's name: a column label keeps the label's size and colour.
  lapHeadName: { flex: 1 },
  lapList: { flex: 1 },
  lapRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  lapName: { flex: 1, fontSize: 17, color: palette.text, fontFamily: fontFamilyFor('sans', 700) },
  lapNumber: { width: LAP_NUMBER_WIDTH, textAlign: 'right', fontVariant: ['tabular-nums'] },
  lapTime: { fontSize: 20, color: palette.text, fontFamily: fontFamilyFor('sans', 800) },
  lapTotal: { fontSize: 17, color: palette.text2, fontFamily: fontFamilyFor('sans', 500) },
  lapNow: { color: palette.copperText },
  sideBySide: { flexDirection: 'row', alignItems: 'flex-start' },
  half: { flex: 1 },
});
