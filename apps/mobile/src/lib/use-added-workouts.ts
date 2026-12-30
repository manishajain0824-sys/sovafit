// The workouts the client added to their own rest days, for the Workouts and Today tabs and the Swap page: the phone's
// saved copy first, then the server's; what each points at (for its card and Start); and Add, Undo and Remove. The rules
// and words are added-workouts-logic.ts's.
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert } from 'react-native';
import type { IsoDate } from '@caltracker/shared';
import { addWorkoutToRestDay, fetchAddedSource, fetchAddedWorkouts, readAddedSources, readSavedAddedWorkouts, readStartedAdded, removeAddedWorkout, saveAddedWorkouts } from './added-workouts-api';
import { ADDED_UNREAD, addPicker, addRefusalText, addedChanged, addedReadFailed, addedReadOk, addedReadSaved, addedSourceRef, addedToShow, addedUndoMessage, addedWithTrade, discardedHere, keptDiscards, removeAlert, removeRefusalText, withoutReopened, type AddPick, type AddedRead, type AddedWorkout, type StartedAdded } from './added-workouts-logic';
import { dayUndoWindowMs } from './day-swap-logic';
import { myUserId } from './me';
import { useActiveLog } from './use-active-log';
import { useFocusEffect } from './use-focus-effect';
import { SWAP_READ_WAIT_MS, swapSourceKey, type SwapSource } from './workout-swap-logic';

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
  const [known, setKnown] = useState<AddedRead>(ADDED_UNREAD);
  const { rows } = known;
  const [started, setStarted] = useState<StartedAdded>({});
  const [sources, setSources] = useState<Record<string, SwapSource | null>>({});
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [undo, setUndo] = useState<AddedWorkout | null>(null);
  const [send] = useState(() => addPicker(addWorkoutToRestDay, randomUUID));
  // Sessions discarded here, kept until rows read after they left the phone are here: the rows may still name them.
  const [discarded, setDiscarded] = useState<ReadonlySet<string>>(new Set());
  const here = useMemo(() => discardedHere({ log, pending, finishedLog }), [log, pending, finishedLog]);
  const hereNow = useRef(here);
  // Whose rows these are: who was signed in before they were read. Only that person's copy is ever written.
  const owner = useRef<string | null>(null);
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
    const still = hereNow.current;
    const me = await myUserId().catch(() => null);
    if (!current()) return;
    owner.current = me;
    const [saved, mine, copies] = await Promise.all([readSavedAddedWorkouts(), readStartedAdded(), readAddedSources()]);
    if (!current()) return;
    setStarted(mine);
    setSources((s) => ({ ...copies, ...s }));
    setKnown((r) => addedReadSaved(r, saved));
    // Slow or no signal and nothing saved: said so, never shown as none.
    const slow = setTimeout(() => current() && setKnown(addedReadFailed), SWAP_READ_WAIT_MS);
    try {
      const fresh = await fetchAddedWorkouts();
      if (!current()) return;
      setKnown(addedReadOk(fresh));
      setDiscarded((d) => keptDiscards(d, fresh, still));
      if (me) await saveAddedWorkouts(me, fresh);
    } catch {
      // The saved ones stay; the tab itself says it is offline.
      if (current()) setKnown(addedReadFailed);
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

  // A session discarded here: remembered, and the rows read again once it has uploaded and left the phone. A read that
  // began before the server heard of it would hide its card until the tab was opened again.
  useEffect(() => {
    const left = [...hereNow.current].some((id) => !here.has(id));
    hereNow.current = here;
    if (here.size > 0) setDiscarded((d) => ([...here].every((id) => d.has(id)) ? d : new Set([...d, ...here])));
    if (left && on) void load();
  }, [here, load, on]);

  // One opened again here is no longer a discarded one, also once it has uploaded and left the phone.
  useEffect(() => {
    setDiscarded((d) => withoutReopened(d, { log, pending, finishedLog }));
  }, [log, pending, finishedLog]);

  const visible = useMemo(
    () => addedToShow(rows, { today, local: { log, pending, finishedLog }, started, logIds, discarded }),
    [rows, today, log, pending, finishedLog, started, logIds, discarded],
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
    setKnown((r) => {
      const out = addedChanged(r, next);
      // A copy of only some of them would pass for all.
      if (out.state === 'read' && owner.current) void saveAddedWorkouts(owner.current, out.rows);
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
    /** Whether the rows are known (the saved copy's or the server's): until then a day isn't called a rest day (emptyDayView). */
    ready: known.state === 'read',
    state: known.state,
    rows,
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
