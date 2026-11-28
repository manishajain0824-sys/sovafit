// Today, live: one Realtime channel for every change of the signed-in client's own workout logs, open only while Today
// is in view (useFocusEffect: removed on blur and unmount, so the logging screen's own channel takes over there).
// workout_logs is published (20261106003000_workout_logs_realtime) and Realtime checks each change against
// workout_logs_select, so a client only hears about their own rows, whoever logs them: a coach taking the workout
// (over again), starting one on his iPad, saving, handing back or finishing reaches Today at once.
// What Today does with each change is decided by todayLogChange (coach-watch.ts).
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { REALTIME_SUBSCRIBE_STATES } from '@supabase/supabase-js';
import type { LogRowChange } from './coach-watch';
import { supabase } from './supabase';

/**
 * Calls `onRow` with the new row of each INSERT or UPDATE of `me`'s workout logs while Today is in view, and
 * `onReconnect` when the channel comes back after a drop (changes may have been missed meanwhile). The first connect
 * after Today comes into view does not call it: Today reads its logs on focus anyway.
 */
export function useTodayLogsLive(me: string | null, onRow: (row: LogRowChange) => void, onReconnect: () => void): void {
  const onRowRef = useRef(onRow);
  onRowRef.current = onRow;
  const onReconnectRef = useRef(onReconnect);
  onReconnectRef.current = onReconnect;

  useFocusEffect(
    useCallback(() => {
      if (!me) return;
      let live = false;
      let connected = false;
      const changed = (payload: { new: unknown }) => onRowRef.current(payload.new as LogRowChange);
      const filter = `client_id=eq.${me}`;
      const channel = supabase
        .channel(`today-logs-${me}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'workout_logs', filter }, changed)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'workout_logs', filter }, changed)
        .subscribe((status) => {
          const was = live;
          live = status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED;
          if (live && !was) {
            if (connected) onReconnectRef.current();
            connected = true;
          }
        });
      return () => {
        void supabase.removeChannel(channel);
      };
    }, [me]),
  );
}
