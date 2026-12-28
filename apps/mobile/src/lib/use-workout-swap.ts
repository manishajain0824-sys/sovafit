// Swap today's workout on Today and Workouts: the coach's switch (the phone's saved copy first, then the server's),
// which of the planned workouts on screen were swapped (the server's swap logs plus the phone's own), and the workout
// chosen for one without starting it (planned_swaps: saved copy first, then the server's), with its Undo.
// Each screen's instance owns its own Undo.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert } from 'react-native';
import { useActiveLog } from './use-active-log';
import {
  clearPlannedSwap,
  fetchAllowWorkoutSwap,
  fetchPlannedSwaps,
  fetchSwapAlternates,
  fetchSwapLogs,
  fetchSwapSource,
  readCachedAllowSwap,
  readCachedPlannedSwaps,
  readCachedSwapSources,
  setPlannedSwap,
} from './workout-swap-api';
import {
  pickFailure,
  storePicks,
  swapCardView,
  swapPickAction,
  swapSourceKey as sourceKey,
  swapReadSettled,
  endedSwapLogs,
  swapsByWorkout,
  undoTarget,
  type PlannedSwap,
  type ServerSwapLog,
  type SwapCardView,
  type SwapLog,
  type SwapAlternate,
  type SwapSource,
} from './workout-swap-logic';

/**
 * A pick in the Swap sheet: a coach workout (the planned one itself goes back to it), a past log, or an alternate the
 * coach added for that day (a library workout).
 */
export type SwapPick = { kind: 'coach'; id: string } | { kind: 'past'; id: string } | { kind: 'alternate'; id: string };

export type WorkoutSwapState = {
  allowSwap: boolean;
  /** Per planned workout id: the alternates the coach added for its program day (swap_alternates); absent: none. */
  alternates: Record<string, SwapAlternate[]>;
  swaps: Record<string, SwapLog>;
  /** Per planned workout id: the workout chosen instead of it, not started yet. */
  planned: Record<string, PlannedSwap>;
  /** Per planned workout id with a chosen workout: its card (name only until its source is read). */
  views: Record<string, SwapCardView>;
  /**
   * Per planned workout id: the chosen workout as read (to start it), null when it is gone; absent until read. The
   * phone's saved copy shows first (so the card and Start work without signal), then the server's.
   */
  sources: Record<string, SwapSource | null>;
  /**
   * Stores (or, for the planned workout itself, clears) the workout chosen for `workoutId`, then shows Undo.
   * `plannedName` (the planned workout's own name) is what Undo shows and a screen reader hears when going back to it.
   * False on failure, or while another swap or Undo is still being saved.
   */
  choose: (workoutId: string, pick: SwapPick, plannedName: string) => Promise<boolean>;
  /** Puts back what was chosen before the last swap (or the planned workout itself). Does nothing while busy. */
  undo: () => Promise<void>;
  /** Stores workouts again that were chosen before a day trade was undone; throws when one can't be. */
  restore: (picks: readonly PlannedSwap[]) => Promise<void>;
  /** Undo goes (a new pick, the page closed), the swap stays. */
  dismissUndo: () => void;
  /**
   * Forgets the workout chosen for `workoutId` (on this screen at once, and on the server; a failure is ignored): "Build
   * my own" started instead, and its swap log wins on the card anyway.
   */
  clear: (workoutId: string) => Promise<void>;
  /** A swap or Undo is being saved: further taps are ignored until it is done. */
  busy: boolean;
  /** Whether the server's swap logs for these workouts have been read (false while loading, or offline). */
  swapLogsRead: boolean;
  undoVisible: boolean;
  /** The workout today's card now shows, for the Undo line; null when Undo isn't showing. */
  undoName: string | null;
};

type UndoWindow = { workoutId: string; previous: PlannedSwap | null; name: string };

const byWorkout = (list: readonly PlannedSwap[], ids: ReadonlySet<string>): Record<string, PlannedSwap> =>
  Object.fromEntries(list.filter((s) => ids.has(s.workoutId)).map((s) => [s.workoutId, s]));

export function useWorkoutSwap(
  workoutIds: readonly string[],
  /** Bumped by pull to refresh (and any other reload) to read again. */
  refreshKey: number = 0,
  /**
   * Swap without starting (swap-without-start-flag.ts: internal accounts only). Off: nothing reads or writes
   * planned_swaps here (`planned` stays empty, `choose` refuses, `undo` and `clear` do nothing), so every card and pick
   * is as before #168.
   */
  withoutStart: boolean = false,
): WorkoutSwapState {
  const { log, listPending: pending, finished, finishedRead } = useActiveLog();
  // Bumped when a finished swap log has left the phone (uploaded): the reads below run again.
  const [left, setLeft] = useState(0);
  const endedHere = useRef<string[]>([]);
  useEffect(() => {
    const now = endedSwapLogs(endedHere.current, log, pending);
    endedHere.current = now.ended;
    if (now.left) setLeft((n) => n + 1);
  }, [log, pending]);
  const [allowSwap, setAllowSwap] = useState(false);
  const [alternates, setAlternates] = useState<Record<string, SwapAlternate[]>>({});
  const [server, setServer] = useState<ServerSwapLog[]>([]);
  // The ids whose swap logs the last server read answered for (swapLogsRead).
  const [readFor, setReadFor] = useState<string | null>(null);
  const [planned, setPlanned] = useState<Record<string, PlannedSwap>>({});
  const [sourceByKey, setSourceByKey] = useState<Record<string, SwapSource | null>>({});
  const [undoWindow, setUndoWindow] = useState<UndoWindow | null>(null);
  const key = workoutIds.join(',');
  const latest = useRef(0);
  // Its own ticket: a swap or Undo makes any planned-swap read still on its way out of date.
  const plannedTicket = useRef(0);
  const plannedRef = useRef(planned);
  plannedRef.current = planned;
  const undoRef = useRef<UndoWindow | null>(null);
  // Sources read (or being read) in this round; a focus or pull to refresh starts a new round, so a coach's edit (or a
  // source gone and back) shows. The old answer stays on screen until the new one arrives.
  const fresh = useRef(new Set<string>());
  const round = useRef(0);
  const [sourceRound, setSourceRound] = useState(0);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  // The sources saved on the phone, before any server answer (one already read on this screen wins).
  useEffect(() => {
    void readCachedSwapSources().then((cached) => {
      if (mounted.current) setSourceByKey((prev) => ({ ...cached, ...prev }));
    });
  }, []);

  const readPlanned = useCallback((ids: readonly string[]) => {
    const ticket = ++plannedTicket.current;
    const want = new Set(ids);
    let fromServer = false;
    void readCachedPlannedSwaps().then((cached) => {
      if (ticket === plannedTicket.current && !fromServer && cached !== null) setPlanned(byWorkout(cached, want));
    });
    // A failed read keeps what's shown.
    void fetchPlannedSwaps(ids).then(
      (rows) => {
        fromServer = true;
        if (ticket === plannedTicket.current && mounted.current) setPlanned(byWorkout(rows, want));
      },
      () => undefined,
    );
  }, []);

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
      // Without signal none show (the switch's choices still do).
      void fetchSwapAlternates(ids).then(
        (rows) => ticket === latest.current && setAlternates(rows),
        () => undefined,
      );
      const notesRead = finishedRead('swap');
      const logsRead = fetchSwapLogs(ids);
      void logsRead.then(
        (rows) => {
          if (ticket !== latest.current) return;
          setServer(rows);
          // Read from the server just now: a note whose swap log this list no longer has as completed ends here.
          // One it does list keeps its note: these logs are not saved on the phone, so without signal the note is
          // what still says the planned workout was done.
          notesRead(ids, rows);
        },
        () => undefined,
      );
      // Answered, failed or slow (offline): the preview's Start comes back (swapReadSettled).
      void swapReadSettled(logsRead).then(() => ticket === latest.current && setReadFor(key));
      if (withoutStart) readPlanned(ids);
      else {
        // Switched off (or not known to be on yet): no stored swap shows, and any read still on its way is dropped.
        plannedTicket.current++;
        setPlanned({});
      }
      round.current++;
      fresh.current = new Set();
      // A "gone" answer isn't kept: it is asked again.
      setSourceByKey((prev) => Object.fromEntries(Object.entries(prev).filter(([, v]) => v !== null)));
      setSourceRound(round.current);
      // refreshKey and `left` only re-run the reads.
      void refreshKey;
      void left;
    }, [key, refreshKey, left, readPlanned, withoutStart, finishedRead]),
  );

  // Each chosen workout's source, read once per source (a failed read is tried again on the next change).
  useEffect(() => {
    for (const swap of Object.values(planned)) {
      const k = sourceKey(swap);
      if (fresh.current.has(k)) continue;
      fresh.current.add(k);
      const at = round.current;
      void fetchSwapSource(swap).then(
        (source) => {
          if (mounted.current && at === round.current) setSourceByKey((prev) => ({ ...prev, [k]: source }));
        },
        // Failed: the old answer stays, and it is asked again on the next change.
        () => at === round.current && fresh.current.delete(k),
      );
    }
  }, [planned, sourceRound]);

  const begin = (): boolean => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    return true;
  };
  const end = () => {
    busyRef.current = false;
    if (mounted.current) setBusy(false);
  };

  // Undo stays until it is used, dismissed or the next swap (the Swap page, MJ 24 Dec 2026).
  const showUndo = useCallback((w: UndoWindow | null) => {
    undoRef.current = w;
    setUndoWindow(w);
  }, []);

  const put = useCallback((workoutId: string, swap: PlannedSwap | null) => {
    plannedTicket.current++;
    setPlanned((prev) => {
      const next = { ...prev };
      if (swap) next[workoutId] = swap;
      else delete next[workoutId];
      plannedRef.current = next;
      return next;
    });
  }, []);

  const choose = useCallback(
    async (workoutId: string, pick: SwapPick, plannedName: string): Promise<boolean> => {
      if (!withoutStart || !begin()) return false;
      try {
        const previous = plannedRef.current[workoutId] ?? null;
        let next: PlannedSwap | null = null;
        try {
          if (swapPickAction(workoutId, pick) === 'clear') await clearPlannedSwap(workoutId);
          else next = await setPlannedSwap(workoutId, pick.kind, pick.id);
        } catch (e) {
          Alert.alert(pickFailure(e, false));
          return false;
        }
        if (!mounted.current) return true;
        put(workoutId, next);
        const name = next?.name ?? plannedName;
        showUndo({ workoutId, previous, name });
        const screenReader = await AccessibilityInfo.isScreenReaderEnabled().catch(() => false);
        if (screenReader) AccessibilityInfo.announceForAccessibility(`Swapped to ${name}. Undo is available.`);
        return true;
      } finally {
        end();
      }
    },
    [put, showUndo, withoutStart],
  );

  const undo = useCallback(async (): Promise<void> => {
    const w = undoRef.current;
    if (!withoutStart || !w || !begin()) return;
    showUndo(null);
    const target = undoTarget(w.previous);
    put(w.workoutId, target.kind === 'set' ? target.swap : null);
    try {
      if (target.kind === 'set') await setPlannedSwap(w.workoutId, target.swap.sourceKind, target.swap.sourceId);
      else await clearPlannedSwap(w.workoutId);
    } catch (e) {
      Alert.alert(pickFailure(e, true));
      if (mounted.current) readPlanned(key ? key.split(',') : []);
    } finally {
      end();
    }
  }, [key, put, readPlanned, showUndo, withoutStart]);

  const restore = useCallback(
    async (picks: readonly PlannedSwap[]): Promise<void> => {
      if (!withoutStart || !begin()) throw new Error('restore swap: not now');
      try {
        await storePicks(picks, async (s) => {
          const stored = await setPlannedSwap(s.workoutId, s.sourceKind, s.sourceId);
          if (mounted.current) put(s.workoutId, stored);
        });
      } finally {
        end();
      }
    },
    [put, withoutStart],
  );

  // Switched off while an Undo shows (the internal answer changed): the bar goes, so nothing more is written.
  useEffect(() => {
    if (!withoutStart) showUndo(null);
  }, [withoutStart, showUndo]);

  const clear = useCallback(
    async (workoutId: string): Promise<void> => {
      if (!withoutStart) return;
      if (undoRef.current?.workoutId === workoutId) showUndo(null);
      put(workoutId, null);
      await clearPlannedSwap(workoutId).catch(() => undefined);
    },
    [put, showUndo, withoutStart],
  );

  const swaps = useMemo(() => swapsByWorkout(server, log, pending, finished), [server, log, pending, finished]);
  const views = useMemo(
    () => Object.fromEntries(Object.entries(planned).map(([id, s]) => [id, swapCardView(s, sourceByKey[sourceKey(s)] ?? null)])),
    [planned, sourceByKey],
  );
  const sources = useMemo(() => {
    const out: Record<string, SwapSource | null> = {};
    for (const [id, s] of Object.entries(planned)) {
      const k = sourceKey(s);
      if (k in sourceByKey) out[id] = sourceByKey[k] ?? null;
    }
    return out;
  }, [planned, sourceByKey]);

  return {
    allowSwap,
    alternates,
    swaps,
    planned,
    views,
    sources,
    choose,
    undo,
    restore,
    clear,
    dismissUndo: useCallback(() => showUndo(null), [showUndo]),
    undoVisible: undoWindow !== null,
    undoName: undoWindow?.name ?? null,
    busy,
    swapLogsRead: readFor === key,
  };
}
