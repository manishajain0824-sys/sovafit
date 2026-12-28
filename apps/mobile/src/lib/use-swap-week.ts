import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, localToday, startOfWeek, type IsoDate } from '@caltracker/shared';
import { workoutStatuses } from './active-log-logic';
import { lockedWorkoutIds, swapDays, type DayDragContext } from './day-swap-logic';
import { fetchLogsForDays, type LogForDay } from './log-api';
import { useActiveLog } from './use-active-log';
import { fetchSwapLogs } from './workout-swap-api';
import { swapsByWorkout, type ServerSwapLog } from './workout-swap-logic';
import { weekdayShort } from './workouts';
import { fetchPlannedBetween } from './workouts-api';
import { swapCalendarDays, type SwapCalendarDay } from './workouts-plan';

type Row = { id: string; name: string; scheduledOn: IsoDate };
/** `marks` null: what was started or swapped couldn't be read, so no day is offered (the days still show). */
type Loaded = { today: IsoDate; rows: Row[]; marks: { logs: LogForDay[]; swaps: ServerSwapLog[] } | null };

async function read(): Promise<Loaded> {
  const today = localToday();
  const planned = await fetchPlannedBetween(today, addDays(today, 6));
  const rows = planned.map((w) => ({ id: w.doc.id, name: w.doc.name, scheduledOn: w.scheduledOn }));
  const marks = await Promise.all([fetchLogsForDays(today, addDays(startOfWeek(today), 6)), fetchSwapLogs(rows.map((r) => r.id))]).then(
    ([logs, swaps]) => ({ logs, swaps }),
    () => null,
  );
  return { today, rows, marks };
}

/**
 * The Swap page's coming days (Luis #49) and what may move among them. Read when the page opens, so it works the same from
 * Today (which only holds today's workouts) and from Workouts; best effort, empty until read.
 */
export function useSwapWeek({ on, allowSwap }: { on: boolean; allowSwap: boolean }) {
  const { log: active, finished, pending } = useActiveLog();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [round, setRound] = useState(0);
  // Counts the trades shown, so a read that began before one doesn't put the old days back.
  const moves = useRef(0);

  useEffect(() => {
    if (!on) setLoaded(null);
  }, [on]);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    const before = moves.current;
    void read().then(
      (next) => alive && before === moves.current && setLoaded(next),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [on, round]);

  const ctx: DayDragContext | null = useMemo(() => {
    if (!loaded?.marks) return null;
    const statuses = workoutStatuses(loaded.marks.logs, active, finished, pending);
    const swaps = swapsByWorkout(loaded.marks.swaps, active, pending, finished);
    return { today: loaded.today, allowSwap, week: loaded.rows, locked: lockedWorkoutIds(loaded.rows, statuses, swaps) };
  }, [loaded, active, finished, pending, allowSwap]);
  // "Swapping" marks today: the page only swaps today's workout, whichever that is after a trade.
  const days: SwapCalendarDay[] = useMemo(
    () => (loaded ? swapCalendarDays(loaded.today, loaded.rows, null, weekdayShort).map((d) => ({ ...d, swapping: d.date === loaded.today })) : []),
    [loaded],
  );

  /** Trades two days on the page at once; the same trade again puts them back. */
  const move = useCallback((a: IsoDate, b: IsoDate) => {
    moves.current++;
    setLoaded((l) => (l ? { ...l, rows: swapDays(l.rows, a, b) } : l));
  }, []);
  /** A trade is being sent: a read begun before it may hold the days of either side of it, so it is ignored. */
  const hold = useCallback(() => void moves.current++, []);
  /** Reads the days again, keeping the ones on the page until then. */
  const reload = useCallback(() => setRound((r) => r + 1), []);
  return { days, rows: loaded?.rows ?? null, today: loaded?.today ?? null, ctx, move, hold, reload };
}
