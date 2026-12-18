// Logger v2: the stopwatch tool between History and Notes (coach feedback 8 Dec). An icon only (a dot while it runs); a tap
// opens the full-screen stopwatch (big-timer-view) with Start/Pause and Reset. The time lives in the pages screen (lib/stopwatch.ts), so it keeps
// running while the client moves between steps; this pill only draws it, ticking while it runs.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View, type ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { tapTarget } from '@caltracker/design-tokens';
import { stopwatchLabel, stopwatchMs, type Stopwatch } from '@/lib/stopwatch';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { toolPillStyle } from '@/components/ui/painter-logger';
import { BigTimerView } from './big-timer-view';

function Glyph({ d, color }: { d: string; color: ColorValue }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
      <Path d={d} />
    </Svg>
  );
}

/** Stopwatch (a dial with a hand and a top button): the clock that counts up. Copper while it runs. */
const STOPWATCH = 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2 2M9.5 2h5';
const RESET = 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5';

export function StopwatchPill({ watch, onToggle, onReset }: { watch: Stopwatch; onToggle: () => void; onReset: () => void }) {
  const { radius, scheme } = useTheme();
  const [open, setOpen] = useState(false);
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
    <>
      <Pressable
        testID="stopwatch"
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={running ? `Stopwatch, running, ${label}` : ms > 0 ? `Stopwatch, paused, ${label}` : 'Stopwatch'}
        accessibilityHint="Opens the full-screen stopwatch"
        accessibilityState={{ selected: running }}
        style={({ pressed }) => [styles.pill, { borderRadius: radius.pill - 2 }, toolPillStyle(running, scheme), pressed && { opacity: pressedOpacity }]}
      >
        <Glyph d={STOPWATCH} color={tint} />
        {running ? <View testID="stopwatch-running-dot" style={styles.dot} /> : null}
      </Pressable>
      <BigTimerView
        testID="stopwatch-big"
        visible={open}
        title="Stopwatch"
        time={label}
        running={running}
        primaryLabel={running ? 'Pause' : ms > 0 ? 'Resume' : 'Start'}
        onPrimary={onToggle}
        resetLabel={canReset ? 'Reset' : null}
        onReset={onReset}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  // Icon only; the row gives every tool the same share of the width (flex: 1).
  pill: { flex: 1, minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.card },
  dot: { position: 'absolute', top: 6, right: 8, width: 8, height: 8, borderRadius: 4, backgroundColor: palette.primary },
});
