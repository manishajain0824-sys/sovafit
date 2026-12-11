// The set timer's screen state (Luis #72): start / stop, the end haptic with the app open, and a local notification
// for the end when the app is in the background. In memory, for the screen's life (like the stopwatch).
import { useCallback, useEffect, useState } from 'react';
import { cancelSetTimerEnd, scheduleSetTimerEnd, timerEndHaptic } from './log-notifications';
import { SET_TIMER_IDLE, setTimerStart, type SetTimer } from './set-timer';

export function useSetTimer(): { timer: SetTimer; startTimer: (seconds: number) => void; stopTimer: () => void } {
  const [timer, setTimer] = useState<SetTimer>(SET_TIMER_IDLE);
  const startTimer = useCallback((seconds: number) => {
    setTimer(setTimerStart(seconds, Date.now()));
    scheduleSetTimerEnd(seconds);
  }, []);
  const stopTimer = useCallback(() => {
    setTimer(SET_TIMER_IDLE);
    cancelSetTimerEnd();
  }, []);
  // Open app: a haptic at zero (the timer then rests on 0:00 until tapped).
  useEffect(() => {
    if (timer.endsAt === null) return undefined;
    const t = setTimeout(timerEndHaptic, Math.max(0, timer.endsAt - Date.now()));
    return () => clearTimeout(t);
  }, [timer.endsAt]);
  useEffect(() => cancelSetTimerEnd, []);
  return { timer, startTimer, stopTimer };
}
