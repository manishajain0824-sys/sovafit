// Today, live: one Realtime channel for every change of the signed-in client's own workout logs, open only while Today
// is in view (useFocusEffect: left on blur and unmount, so the logging screen's own channel takes over there).
// workout_logs is published (20261106003000_workout_logs_realtime) and Realtime checks each change against
// workout_logs_select, so a client only hears about their own rows, whoever logs them: a coach taking the workout
// (over again), starting one on his iPad, saving, handing back or finishing reaches Today at once.
// The join goes through subscribeChanges (realtime.ts): a fresh topic each time Today comes into view, and the
// client's token loaded first. What Today does with each change is decided by todayLogChange (coach-watch.ts).
import { useFocusEffect } from './use-focus-effect';
import { useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import type { LogRowChange } from './coach-watch';
import { subscribeChanges } from './realtime';

export type TodayLiveHandlers = {
  /** The new row of an INSERT or UPDATE of one of the client's logs. */
  onRow: (row: LogRowChange) => void;
  /**
   * Catch up: the channel joined (on coming into view, a change may have landed between Today's read and the join)
   * or rejoined after a drop, or the app came back to the foreground (iOS may have dropped the socket meanwhile).
   */
  onCatchUp: () => void;
};

/** Joins the channel for `me`'s logs and returns the function that leaves it. Nothing is called once left. */
export function subscribeTodayLogs(me: string, handlers: TodayLiveHandlers): () => void {
  let active = true;
  const leave = subscribeChanges(
    `today-logs-${me}`,
    [{ table: 'workout_logs', filter: `client_id=eq.${me}`, events: ['INSERT', 'UPDATE'] }],
    {
      onChange: (_table, row) => {
        if (active) handlers.onRow(row);
      },
      onReady: () => {
        if (active) handlers.onCatchUp();
      },
    },
  );
  const sub = AppState.addEventListener('change', (state) => {
    if (active && state === 'active') handlers.onCatchUp();
  });
  return () => {
    active = false;
    sub.remove();
    leave();
  };
}

/** subscribeTodayLogs while Today is in view (and `me` is signed in), with the latest handlers. */
export function useTodayLogsLive(me: string | null, onRow: TodayLiveHandlers['onRow'], onCatchUp: TodayLiveHandlers['onCatchUp']): void {
  const latest = useRef({ onRow, onCatchUp });
  latest.current = { onRow, onCatchUp };

  useFocusEffect(
    useCallback(() => {
      if (!me) return;
      return subscribeTodayLogs(me, {
        onRow: (row) => latest.current.onRow(row),
        onCatchUp: () => latest.current.onCatchUp(),
      });
    }, [me]),
  );
}
