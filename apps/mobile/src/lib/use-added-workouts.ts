// The workouts the client added to their own rest days, for the Workouts and Today tabs and the Swap page: the phone's
// saved copy first, then the server's; what each points at (for its card and Start); and Add, Undo and Remove. The rules
// and words are added-workouts-logic.ts's.
import { randomUUID } from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert } from 'react-native';
import type { IsoDate } from '@caltracker/shared';
import { addWorkoutToRestDay, fetchAddedSource, fetchAddedWorkouts, readAddedSources, readSavedAddedWorkouts, readStartedAdded, removeAddedWorkout, saveAddedWorkouts } from './added-workouts-api';
import { addPicker, addRefusalText, addedSourceRef, addedToShow, addedUndoMessage, addedWithTrade, removeAlert, removeRefusalText, type AddPick, type AddedWorkout, type StartedAdded } from './added-workouts-logic';
import { dayUndoWindowMs } from './day-swap-logic';
import { useActiveLog } from './use-active-log';
import { SWAP_READ_WAIT_MS, swapSourceKey, type SwapSource } from './workout-swap-logic';

const NONE: readonly AddedWorkout[] = [];

/** `message` null: nothing was sent, the first tap is still on its way. */
export type AddResult = { ok: true } | { ok: false; message: string | null };

export function useAddedWorkouts(p: {
  today: IsoDate;
  /** The ids of the client's sessions on screen (extrasForDays): one started from an added workout shows instead of it. */
  logIds: ReadonlySet<string>;
  /** Bumped by pull to refresh to read again. */
  refreshKey?: number;
  /** False: nothing is read (a preview of something else). */
  on?: boolean;
}) {
  const { today, logIds, refreshKey = 0, on = true } = p;
  const { log, pending, finishedLog } = useActiveLog();
  // Null: neither the saved copy nor the server's has been read yet.
  const [rows, setRows] = useState<readonly AddedWorkout[] | null>(null);
  const [started, setStarted] = useState<StartedAdded>({});
  const [sources, setSources] = useState<Record<string, SwapSource | null>>({});
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [undo, setUndo] = useState<AddedWorkout | null>(null);
  const [send] = useState(() => addPicker(addWorkoutToRestDay, randomUUID));
  const mounted = useRef(true);
  // Counts reads and local changes: a read that began before the newest one is dropped.
  const ticket = useRef(0);
  const readNow = useRef(new Set<string>());
  const [round, setRound] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissUndo = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setUndo(null);
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const load = useCallback(async () => {
    const at = ++ticket.current;
    const current = () => mounted.current && at === ticket.current;
    const [saved, mine, copies] = await Promise.all([readSavedAddedWorkouts(), readStartedAdded(), readAddedSources()]);
    if (!current()) return;
    setStarted(mine);
    setSources((s) => ({ ...copies, ...s }));
    if (saved) setRows((r) => r ?? saved);
    // Slow or no signal and nothing saved: the day shows without them.
    const slow = setTimeout(() => current() && setRows((r) => r ?? NONE), SWAP_READ_WAIT_MS);
    try {
      const fresh = await fetchAddedWorkouts();
      if (!current()) return;
      setRows(fresh);
      await saveAddedWorkouts(fresh);
    } catch {
      // The saved ones stay; the tab itself says it is offline.
      if (current()) setRows((r) => r ?? NONE);
    } finally {
      clearTimeout(slow);
      if (mounted.current && at === ticket.current) {
        readNow.current = new Set();
        setRound((n) => n + 1);
      }
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (on) void load();
      // refreshKey only re-runs the read.
      void refreshKey;
    }, [load, refreshKey, on]),
  );

  const visible = useMemo(
    () => addedToShow(rows ?? NONE, { today, local: { log, pending, finishedLog }, started, logIds }),
    [rows, today, log, pending, finishedLog, started, logIds],
  );

  // What each one points at, read once per read of the rows (a failed read keeps the copy and is asked again next time).
  useEffect(() => {
    if (round === 0) return;
    for (const a of visible) {
      const ref = addedSourceRef(a);
      if (!ref) continue;
      const k = swapSourceKey(ref);
      if (readNow.current.has(k)) continue;
      readNow.current.add(k);
      void fetchAddedSource(ref).then(
        (source) => mounted.current && setSources((s) => ({ ...s, [k]: source })),
        () => undefined,
      );
    }
  }, [visible, round]);

  const sourceOf = useCallback(
    (a: AddedWorkout): SwapSource | null | undefined => {
      const ref = addedSourceRef(a);
      return ref ? sources[swapSourceKey(ref)] : undefined;
    },
    [sources],
  );

  /** A change made here: shown at once and saved, and any read still on its way is dropped. */
  const change = useCallback((next: (r: readonly AddedWorkout[]) => AddedWorkout[]) => {
    ticket.current++;
    setRows((r) => {
      const out = next(r ?? NONE);
      void saveAddedWorkouts(out);
      return out;
    });
  }, []);

  /** Puts a workout on a coming rest day (then the sheet closes). A refusal is in `addError` too, for the open sheet. */
  const add = useCallback(
    async (pick: AddPick): Promise<AddResult> => {
      setAddError(null);
      setAdding(true);
      try {
        const row = await send(pick);
        if (!row) return { ok: false, message: null }; // the first tap is still on its way
        if (!mounted.current) return { ok: true };
        setAdding(false);
        change((r) => [...r.filter((x) => x.id !== row.id), row]);
        dismissUndo();
        setUndo(row);
        const screenReader = await AccessibilityInfo.isScreenReaderEnabled().catch(() => false);
        if (screenReader) AccessibilityInfo.announceForAccessibility(`${addedUndoMessage(row.name, row.day)}. Undo is available.`);
        if (mounted.current) timer.current = setTimeout(() => setUndo((u) => (u?.id === row.id ? null : u)), dayUndoWindowMs(screenReader));
        void load();
        return { ok: true };
      } catch (e) {
        const message = addRefusalText(e);
        if (mounted.current) {
          setAdding(false);
          setAddError(message);
          void load(); // the server knows better what is on that day
        }
        return { ok: false, message };
      }
    },
    [change, dismissUndo, load, send],
  );

  const removeNow = useCallback(
    async (row: AddedWorkout): Promise<void> => {
      if (removing !== null) return;
      setRemoving(row.id);
      try {
        await removeAddedWorkout(row.id);
        if (mounted.current) change((r) => r.filter((x) => x.id !== row.id));
      } catch (e) {
        Alert.alert(removeRefusalText(e));
      } finally {
        if (mounted.current) {
          setRemoving(null);
          void load();
        }
      }
    },
    [change, load, removing],
  );

  /** The Undo bar: the same as Remove, without asking. */
  const undoAdd = useCallback(async () => {
    if (!undo) return;
    dismissUndo();
    await removeNow(undo);
  }, [dismissUndo, removeNow, undo]);

  /** Remove, after the phone's own alert. `others`: how many other workouts are on that day. */
  const askRemove = useCallback(
    (row: AddedWorkout, others: number) => {
      const words = removeAlert(row.name, row.day, others);
      Alert.alert(words.title, words.message, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            dismissUndo();
            void removeNow(row);
          },
        },
      ]);
    },
    [dismissUndo, removeNow],
  );

  /** A trade of two days, shown at once; returns how to put it back. */
  const trade = useCallback(
    (a: IsoDate, b: IsoDate) => {
      change((r) => addedWithTrade(r, a, b));
      return () => {
        change((r) => addedWithTrade(r, a, b));
        void load();
      };
    },
    [change, load],
  );

  return {
    /** Whether the rows are known (the saved copy's or the server's): until then a day isn't called a rest day. */
    ready: rows !== null,
    rows: rows ?? NONE,
    started,
    visible,
    sourceOf,
    add,
    adding,
    addError,
    clearAddError: useCallback(() => setAddError(null), []),
    removing,
    askRemove,
    undo,
    undoAdd,
    dismissUndo,
    trade,
    reload: load,
  };
}
