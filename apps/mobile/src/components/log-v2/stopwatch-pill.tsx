// Logger v2: the small stopwatch between History and Notes (coach feedback 8 Dec). Tap the time to start or pause; ↺
// resets (only while paused with time on it). The time lives in the pages screen (lib/stopwatch.ts), so it keeps
// running while the client moves between steps; this pill only draws it, ticking while it runs.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { tapTarget } from '@caltracker/design-tokens';
import { stopwatchLabel, stopwatchMs, type Stopwatch } from '@/lib/stopwatch';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pillFill, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const MAX_FONT_SCALE = logMaxFontScale(1.2);

function Glyph({ d, color }: { d: string; color: ColorValue }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
      <Path d={d} />
    </Svg>
  );
}

/** Stopwatch (a dial with a hand and a top button): the clock that counts up. Copper while it runs. */
const STOPWATCH = 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2 2M9.5 2h5';
const RESET = 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5';

export function StopwatchPill({ watch, onToggle, onReset }: { watch: Stopwatch; onToggle: () => void; onReset: () => void }) {
  const { logText: text, radius, lift, darkRefresh } = useTheme();
  const running = watch.since !== null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [running]);
  const ms = stopwatchMs(watch, running ? now : 0);
  const label = stopwatchLabel(ms);
  const canReset = !running && ms > 0;
  const tint = running ? palette.primary : palette.text2;
  return (
    <View
      testID="stopwatch"
      style={[styles.pill, { borderRadius: radius.pill - 2 }, darkRefresh ? [styles.fillRefresh, lift('button')] : lift('outline')]}
    >
      <Pressable
        testID="stopwatch-toggle"
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={`Stopwatch ${label}`}
        accessibilityHint={running ? 'Pauses the stopwatch' : 'Starts the stopwatch'}
        accessibilityState={{ selected: running }}
        // Never reaching over ↺: the pill body only starts and pauses.
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 0 }}
        style={({ pressed }) => [styles.toggle, pressed && { opacity: pressedOpacity }]}
      >
        <Glyph d={STOPWATCH} color={tint} />
        <Text testID="stopwatch-time" maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.time, running && styles.timeRunning]}>
          {label}
        </Text>
      </Pressable>
      {canReset ? (
        <Pressable
          testID="stopwatch-reset"
          onPress={onReset}
          accessibilityRole="button"
          accessibilityLabel="Reset stopwatch"
          // Its own full tap target: 44 wide (it takes the pill's right padding), 40 tall + 4 above and below; none
          // reaches over the time, so the pill body never resets.
          hitSlop={{ top: 4, bottom: 4, left: 0, right: 0 }}
          style={({ pressed }) => [styles.reset, pressed && { opacity: pressedOpacity }]}
        >
          <Glyph d={RESET} color={palette.text2} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { minHeight: tapTarget.min - 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: palette.card, paddingHorizontal: 10 },
  fillRefresh: { backgroundColor: pillFill },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: tapTarget.min - 4 },
  // Tabular digits so the pill doesn't jiggle every second.
  time: { color: palette.text, fontFamily: fontFamilyFor('sans', 700), fontVariant: ['tabular-nums'], minWidth: 34 },
  timeRunning: { color: palette.copperText },
  reset: { width: tapTarget.min, marginRight: -10, minHeight: tapTarget.min - 4, alignItems: 'center', justifyContent: 'center' },
});
