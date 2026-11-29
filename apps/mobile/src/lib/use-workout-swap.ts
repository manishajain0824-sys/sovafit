// Swap today's workout on Today and Workouts: the coach's switch (the phone's saved copy first, then the server's),
// and which of the planned workouts on screen were swapped (the server's swap logs plus the phone's own).
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useActiveLog } from './use-active-log';
import { fetchAllowWorkoutSwap, fetchSwapLogs, readCachedAllowSwap } from './workout-swap-api';
import { swapsByWorkout, type ServerSwapLog, type SwapLog } from './workout-swap-logic';

export function useWorkoutSwap(
  workoutIds: readonly string[],
  /** Bumped by pull to refresh (and any other reload) to read again. */
  refreshKey: number = 0,
): { allowSwap: boolean; swaps: Record<string, SwapLog> } {
  const { log, pending } = useActiveLog();
  const [allowSwap, setAllowSwap] = useState(false);
  const [server, setServer] = useState<ServerSwapLog[]>([]);
  const key = workoutIds.join(',');
  const latest = useRef(0);

  useFocusEffect(
    useCallback(() => {
      const ticket = ++latest.current;
      const ids = key ? key.split(',') : [];
      void readCachedAllowSwap().then((cached) => {
        if (ticket === latest.current && cached !== null) setAllowSwap(cached);
      });
      // Without signal the saved copy stays (off when it was never read).
      void fetchAllowWorkoutSwap().then(
        (on) => ticket === latest.current && setAllowSwap(on),
        () => undefined,
      );
      void fetchSwapLogs(ids).then(
        (rows) => ticket === latest.current && setServer(rows),
        () => undefined,
      );
      // refreshKey only re-runs the reads.
      void refreshKey;
    }, [key, refreshKey]),
  );

  const swaps = useMemo(() => swapsByWorkout(server, log, pending), [server, log, pending]);
  return { allowSwap, swaps };
}
