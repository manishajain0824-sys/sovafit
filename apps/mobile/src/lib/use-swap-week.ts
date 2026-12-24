import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, localToday, startOfWeek, type IsoDate } from '@caltracker/shared';
import { workoutStatuses } from './active-log-logic';
import { fetchAddedWorkouts, readSavedAddedWorkouts, readStartedAdded } from './added-workouts-api';
import { addedToShow, addedWithTrade, type AddedWorkout, type StartedAdded } from './added-workouts-logic';
import { lockedWorkoutIds, swapDays, type DayDragContext } from './day-swap-logic';
import { extrasForDays, type ExtraLog } from './extra-logs';
import { fetchExtraLogs, fetchLogsForDays, type LogForDay } from './log-api';
import { useActiveLog } from './use-active-log';
import { fetchSwapLogs } from './workout-swap-api';
import { swapsByWorkout, type ServerSwapLog } from './workout-swap-logic';
import { weekdayShort } from './workouts';
import { fetchPlannedBetween } from './workouts-api';
import { swapCalendarDays, type SwapCalendarDay } from './workouts-plan';

/** `added`: put there by the client (client_added_workouts), not planned: it moves with its day, but is never swapped. */
type Row = { id: string; name: string; scheduledOn: IsoDate; added?: true };
type Added = { rows: AddedWorkout[]; started: StartedAdded; extras: ExtraLog[] };
/** `marks` null: what was started or swapped couldn't be read, so no day is offered (the days still show). */
type Loaded = { today: IsoDate; rows: Row[]; added: Added; marks: { logs: LogForDay[]; swaps: ServerSwapLog[] } | null };

async function read(): Promise<Loaded> {
  const today = localToday();
  const [planned, added] = await Promise.all([fetchPlannedBetween(today, addDays(today, 6)), readAdded(today)]);
  const rows = planned.map((w) => ({ id: w.doc.id, name: w.doc.name, scheduledOn: w.scheduledOn }));
  const marks = await Promise.all([fetchLogsForDays(today, addDays(startOfWeek(today), 6)), fetchSwapLogs(rows.map((r) => r.id))]).then(
    ([logs, swaps]) => ({ logs, swaps }),
    () => null,
  );
  return { today, rows, added, marks };
}

/** What the client added to those days: the server's, else the phone's saved copy (best effort). */
async function readAdded(today: IsoDate): Promise<Added> {
  const [rows, started, extras] = await Promise.all([
    fetchAddedWorkouts(today).catch(() => readSavedAddedWorkouts()),
    readStartedAdded(),
    fetchExtraLogs(today, today).catch((): ExtraLog[] => []),
  ]);
  return { rows: rows ?? [], started, extras };
}

/**
 * The Swap page's coming days (Luis #49) and what may move among them. Read when the page opens, so it works the same from
 * Today (which only holds today's workouts) and from Workouts; best effort, empty until read.
 */
export function useSwapWeek({ on, allowSwap }: { on: boolean; allowSwap: boolean }) {
  const { log: active, finished, finishedLog, pending } = useActiveLog();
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

  // The days' workouts: the planned ones, and the added ones still to do.
  const rows: Row[] | null = useMemo(() => {
    if (!loaded) return null;
    const { today, added } = loaded;
    const local = { log: active, pending, finishedLog };
    const logIds = new Set(extrasForDays(added.extras, local, today, today).map((x) => x.id));
    const end = addDays(today, 6);
    const mine = addedToShow(added.rows, { today, local, started: added.started, logIds }).filter((a) => a.day <= end);
    return [...loaded.rows, ...mine.map((a) => ({ id: a.id, name: a.name, scheduledOn: a.day, added: true as const }))];
  }, [loaded, active, pending, finishedLog]);

  const ctx: DayDragContext | null = useMemo(() => {
    if (!loaded?.marks || !rows) return null;
    const statuses = workoutStatuses(loaded.marks.logs, active, finished, pending);
    const swaps = swapsByWorkout(loaded.marks.swaps, active, pending);
    return { today: loaded.today, allowSwap, week: rows, locked: lockedWorkoutIds(rows, statuses, swaps) };
  }, [loaded, rows, active, finished, pending, allowSwap]);
  // "Swapping" marks today: the page only swaps today's workout, whichever that is after a trade.
  const days: SwapCalendarDay[] = useMemo(
    () => (loaded && rows ? swapCalendarDays(loaded.today, rows, null, weekdayShort).map((d) => ({ ...d, swapping: d.date === loaded.today })) : []),
    [loaded, rows],
  );

  /** Trades two days on the page at once; the same trade again puts them back. */
  const move = useCallback((a: IsoDate, b: IsoDate) => {
    moves.current++;
    setLoaded((l) => (l ? { ...l, rows: swapDays(l.rows, a, b), added: { ...l.added, rows: addedWithTrade(l.added.rows, a, b) } } : l));
  }, []);
  /** A trade is being sent: a read begun before it may hold the days of either side of it, so it is ignored. */
  const hold = useCallback(() => void moves.current++, []);
  /** Reads the days again, keeping the ones on the page until then. */
  const reload = useCallback(() => setRound((r) => r + 1), []);
  return { days, rows, today: loaded?.today ?? null, ctx, move, hold, reload };
}
