// Logger v2: the set TIMER next to the stopwatch (Luis #72). Idle: tap opens the 3-wheel picker (presets, minutes,
// seconds) and "Start timer" runs it. Running: the countdown in copper; tap stops it. At zero it shows "Time's up"
// until tapped. An hourglass, so it never reads as the stopwatch (which counts up, with the stopwatch icon).
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { tapTarget } from '@caltracker/design-tokens';
import { setTimerDone, setTimerLeft, type SetTimer } from '@/lib/set-timer';
import { stopwatchLabel } from '@/lib/stopwatch';
import { fontFamilyFor } from '@/theme/fonts';
import { palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { toolPillStyle } from '@/components/ui/painter-logger';
import { BigTimerView } from './big-timer-view';
import { BIG_TIMER_PRESETS, bigStaysOpen, selectedBigPreset, timerPillText, timerToolLabel } from './tool-state';
import { TimeWheelSheet } from './time-wheel-sheet';

/** Hourglass. */
export const TIMER_ICON = 'M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9';

export function TimerPill({ timer, onStart, onStop, lastSeconds }: { timer: SetTimer; onStart: (seconds: number) => void; onStop: () => void; lastSeconds: number | null }) {
  const { radius, scheme } = useTheme();
  const [picking, setPicking] = useState(false);
  const [big, setBig] = useState(false);
  const running = timer.endsAt !== null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [running, timer.endsAt]);
  // A stopped timer closes its full-screen view for good (else the next start would jump straight into it).
  useEffect(() => {
    setBig((b) => bigStaysOpen(b, running));
  }, [running]);
  const done = running && setTimerDone(timer, now);
  const clock = running ? stopwatchLabel(setTimerLeft(timer, now) * 1000) : stopwatchLabel((lastSeconds ?? 0) * 1000);
  const pillText = timerPillText(running, clock);
  const tint = running ? palette.primary : palette.text2;
  return (
    <>
      <Pressable
        testID="set-timer"
        onPress={() => (running ? setBig(true) : setPicking(true))}
        accessibilityRole="button"
        accessibilityLabel={timerToolLabel(running, done)}
        accessibilityHint={running ? 'Opens the full-screen timer' : 'Pick a time and start the countdown'}
        accessibilityState={{ selected: running }}
        style={({ pressed }) => [styles.pill, { borderRadius: radius.pill - 2 }, toolPillStyle(running, scheme), pressed && { opacity: pressedOpacity }]}
      >
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
          <Path d={TIMER_ICON} />
        </Svg>
        {pillText ? (
          <Text testID="set-timer-clock" accessible={false} numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.clock, { color: palette.copperText }]}>
            {pillText}
          </Text>
        ) : null}
      </Pressable>
      <BigTimerView
        testID="set-timer-big"
        visible={big && running}
        title="Timer"
        time={done ? "Time's up" : clock}
        running={running && !done}
        primaryLabel={done ? 'Done' : 'Stop timer'}
        onPrimary={() => {
          setBig(false);
          onStop();
        }}
        resetLabel={done ? null : 'Restart'}
        onReset={() => onStart(timer.total)}
        // One tap on a time starts it, also at "Time's up" (no Close and restart).
        presets={{ seconds: BIG_TIMER_PRESETS, selected: selectedBigPreset(timer.total), onPick: onStart }}
        onClose={() => setBig(false)}
      />
      <TimeWheelSheet
        visible={picking}
        title="Set timer"
        seconds={lastSeconds}
        confirmLabel="Start timer"
        onClose={() => setPicking(false)}
        onConfirm={(sec) => {
          setPicking(false);
          onStart(sec);
          setBig(true);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  // Icon only; the row gives every tool the same share of the width (flex: 1).
  pill: { flex: 1, flexDirection: 'row', gap: 6, minHeight: tapTarget.min, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.card },
  // The live countdown beside the hourglass (it replaces the old dot); tabular digits so it does not jitter.
  clock: { fontSize: 15, fontFamily: fontFamilyFor('sans', 700), fontVariant: ['tabular-nums'] },
});
