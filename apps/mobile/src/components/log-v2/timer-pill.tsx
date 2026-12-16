// Logger v2: the set TIMER next to the stopwatch (Luis #72). Idle: tap opens the 3-wheel picker (presets, minutes,
// seconds) and "Start timer" runs it. Running: the countdown in copper; tap stops it. At zero it shows "Time's up"
// until tapped. An hourglass, so it never reads as the stopwatch (which counts up, with the stopwatch icon).
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { tapTarget } from '@caltracker/design-tokens';
import { setTimerDone, setTimerLeft, type SetTimer } from '@/lib/set-timer';
import { stopwatchLabel } from '@/lib/stopwatch';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pillFill, pressedOpacity } from '@/theme/theme';
import { logMaxFontScale } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';
import { TimeWheelSheet } from './time-wheel-sheet';

const MAX_FONT_SCALE = logMaxFontScale(1.2);
/** Hourglass. */
export const TIMER_ICON = 'M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9';

export function TimerPill({ timer, onStart, onStop, lastSeconds }: { timer: SetTimer; onStart: (seconds: number) => void; onStop: () => void; lastSeconds: number | null }) {
  const { logText: text, radius, lift, darkRefresh } = useTheme();
  const [open, setOpen] = useState(false);
  const running = timer.endsAt !== null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [running, timer.endsAt]);
  const done = running && setTimerDone(timer, now);
  const label = done ? "Time's up" : running ? stopwatchLabel(setTimerLeft(timer, now) * 1000) : '';
  const tint = running ? palette.primary : palette.text2;
  return (
    <>
      <Pressable
        testID="set-timer"
        onPress={() => (running ? onStop() : setOpen(true))}
        accessibilityRole="button"
        accessibilityLabel={running ? `Timer ${label}` : 'Set timer'}
        accessibilityHint={running ? 'Stops the timer' : 'Pick a time and start the countdown'}
        accessibilityState={{ selected: running }}
        style={({ pressed }) => [styles.pill, !running && styles.pillIcon, { borderRadius: radius.pill - 2 }, darkRefresh ? [styles.fillRefresh, lift('button')] : lift('outline'), pressed && { opacity: pressedOpacity }]}
      >
        <View accessible={false}>
          <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
            <Path d={TIMER_ICON} />
          </Svg>
        </View>
        {running ? (
          <Text testID="set-timer-time" numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text('body'), styles.time, styles.timeRunning]}>
            {label}
          </Text>
        ) : null}
      </Pressable>
      <TimeWheelSheet
        visible={open}
        title="Set timer"
        seconds={lastSeconds}
        confirmLabel="Start timer"
        onClose={() => setOpen(false)}
        onConfirm={(sec) => {
          setOpen(false);
          onStart(sec);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  pill: { flex: 1, minHeight: tapTarget.min - 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: palette.card, paddingHorizontal: 10 },
  // Idle: icon only, the same square-ish pill as History and Notes (owner, 14 Dec); running shows the countdown.
  pillIcon: { flex: 0, width: tapTarget.min + 8, paddingHorizontal: 0 },
  fillRefresh: { backgroundColor: pillFill },
  time: { color: palette.text, fontFamily: fontFamilyFor('sans', 700), fontVariant: ['tabular-nums'] },
  timeRunning: { color: palette.copperText },
});
