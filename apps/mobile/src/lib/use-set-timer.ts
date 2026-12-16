// The set timer's screen state (Luis #72): start / stop, the end haptic with the app open, and a local notification
// for the end when the app is in the background. In memory, for the screen's life (like the stopwatch).
import { useCallback, useEffect, useState } from 'react';
import { cancelSetTimerEnd, scheduleSetTimerEnd, timerEndHaptic } from './log-notifications';
import { createZeroGate, playTimerEndSound } from './set-timer-sound';
import { SET_TIMER_IDLE, setTimerStart, type SetTimer } from './set-timer';

export function useSetTimer(): { timer: SetTimer; startTimer: (seconds: number) => void; stopTimer: () => void } {
  const [timer, setTimer] = useState<SetTimer>(SET_TIMER_IDLE);
  const [gate] = useState(createZeroGate);
  const startTimer = useCallback((seconds: number) => {
    setTimer(setTimerStart(seconds, Date.now()));
    scheduleSetTimerEnd(seconds);
  }, []);
  const stopTimer = useCallback(() => {
    setTimer(SET_TIMER_IDLE);
    cancelSetTimerEnd();
  }, []);
  // Open app: a haptic and a soft chime at zero, once (the timer then rests on 0:00 until tapped). Stop disarms it.
  useEffect(() => {
    if (timer.endsAt === null) return undefined;
    gate.arm();
    const t = setTimeout(() => {
      if (!gate.fire()) return;
      timerEndHaptic();
      void playTimerEndSound();
    }, Math.max(0, timer.endsAt - Date.now()));
    return () => {
      clearTimeout(t);
      gate.cancel();
    };
  }, [timer.endsAt, gate]);
  useEffect(() => cancelSetTimerEnd, []);
  return { timer, startTimer, stopTimer };
}
