// Starting a workout from the Workouts tab and its Preview: one workout at a time (the one going is offered
// instead), a planned workout from the server's newest copy when it answers quickly, else the copy already on
// screen, so Start works with poor signal.
import { useRouter } from 'expo-router';
import { useFocusEffect } from './use-focus-effect';
import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { canSwapFromPast, type WorkoutDoc } from '@caltracker/shared';
import { startFailure, within } from './active-log-logic';
import { fetchAddedSource, readAddedSources } from './added-workouts-api';
import { addedSourceRef, type AddedStartFrom, type AddedWorkout } from './added-workouts-logic';
import { reportError } from './error-reporting';
import { fetchLog } from './log-api';
import { fetchSwapSource, fetchUsableExercises, readCachedSwapSource } from './workout-swap-api';
import { swappedStartStep, swapSourceKey, type PlannedSwap, type SwapSource } from './workout-swap-logic';
import { NothingToResume, useActiveLog } from './use-active-log';
import { fetchWorkoutDetail } from './workouts-api';

/** How long Start waits for the server before using the copy on screen. */
export const DETAIL_WAIT_MS = 5000;
export const START_FAILED = 'Couldn’t start a workout. Try again.';
/** A past workout couldn't be read (no signal, or it is gone). */
export const PAST_FAILED = 'Couldn’t open that workout. Check your connection and try again.';
/** Every exercise of that past workout is gone (deleted by the coach, or from an earlier coach). */
export const PAST_NOTHING_LEFT = 'That workout’s exercises aren’t available any more. Pick another or build your own.';

/** The alert for a failed start: the specific note for a plan that can't be started, else the generic one. Reports with a step only (no names or values). */
export function startFailed(e: unknown, generic: string = START_FAILED): void {
  const { message, step } = startFailure(e, generic);
  reportError('sync', e, { step });
  Alert.alert(message);
}

export function useStartWorkout() {
  const router = useRouter();
  const { log: active, start, startEmpty, startPast: beginPast, startCoachPlan: beginCoachPlan, startAnyTime: beginAnyTime, startAdded: beginAdded, takeOver } = useActiveLog();
  // 'unplanned' or the planned workout's id while it starts.
  const [starting, setStarting] = useState<string | null>(null);
  // The guard itself is a ref: state only updates on the next render, so two quick taps could both get past it.
  const startingRef = useRef(false);
  const inProgress = active?.status === 'in_progress' ? active : null;

  // Set when the logging screen or a summary is opened, cleared when this screen is back in view: one tap, one
  // screen (as on Today), so a double tap never stacks two copies.
  const navigating = useRef(false);
  useFocusEffect(
    useCallback(() => {
      navigating.current = false;
    }, []),
  );

  const openLog = useCallback(
    (id: string) => {
      if (navigating.current) return;
      navigating.current = true;
      router.push({ pathname: '/log/[id]', params: { id } });
    },
    [router],
  );
  const openSummary = useCallback(
    (id: string) => {
      if (navigating.current) return;
      navigating.current = true;
      router.push({ pathname: '/log/[id]/summary', params: { id } });
    },
    [router],
  );

  /** False (and offers the workout going) when another one is in progress. */
  const isFree = useCallback((): boolean => {
    if (!inProgress) return true;
    Alert.alert(`${inProgress.name} is still going`, 'Finish or discard it before starting another workout.', [
      { text: 'Cancel', style: 'cancel' },
      { text: `Resume ${inProgress.name}`, onPress: () => openLog(inProgress.id) },
    ]);
    return false;
  }, [inProgress, openLog]);

  const startPlanned = useCallback(
    async (doc: WorkoutDoc) => {
      if (startingRef.current) return;
      if (inProgress?.workoutId === doc.id) {
        openLog(inProgress.id);
        return;
      }
      if (!isFree()) return;
      startingRef.current = true;
      setStarting(doc.id);
      try {
        // The newest copy is read while the provider checks for a workout in progress (build 18: in parallel).
        const log = await start(within(fetchWorkoutDetail(doc.id), DETAIL_WAIT_MS).then((fresh) => fresh?.doc ?? doc));
        openLog(log.id);
      } catch (e) {
        startFailed(e);
      } finally {
        startingRef.current = false;
        setStarting(null);
      }
    },
    [inProgress, isFree, openLog, start],
  );

  /**
   * "Start workout" on a shared "Any time" workout `itemId`, from its Preview. `plan` is what the Preview showed: today's
   * planned copy (`copyId`) when one is still to do (its exercises are used and the day is ticked off, never missed), else
   * the shared workout itself. The newest copy is read within DETAIL_WAIT_MS, else the one in hand, so Start works with
   * poor signal and offline. A session of this item already going is opened instead.
   */
  const startAnyTime = useCallback(
    async (itemId: string, plan: WorkoutDoc, copyId: string | null) => {
      if (startingRef.current) return;
      if (inProgress && (inProgress.anyTimeWorkoutId === itemId || (copyId !== null && inProgress.workoutId === copyId))) {
        openLog(inProgress.id);
        return;
      }
      if (!isFree()) return;
      startingRef.current = true;
      setStarting(itemId);
      try {
        const log = await beginAnyTime(within(fetchWorkoutDetail(plan.id), DETAIL_WAIT_MS).then((fresh) => fresh?.doc ?? plan), itemId, copyId);
        openLog(log.id);
      } catch (e) {
        startFailed(e);
      } finally {
        startingRef.current = false;
        setStarting(null);
      }
    },
    [beginAnyTime, inProgress, isFree, openLog],
  );

  /**
   * "Build my own": true when the blank workout started (the sheet can close). With `replacesWorkoutId` it is built
   * instead of that planned workout of today (Swap); with null it is an ordinary unplanned log (Log a workout).
   */
  const startUnplanned = useCallback(
    async (name: string, replacesWorkoutId: string | null): Promise<boolean> => {
      if (startingRef.current) return false;
      startingRef.current = true;
      setStarting('unplanned');
      try {
        const log = await startEmpty(name, replacesWorkoutId);
        openLog(log.id);
        return true;
      } catch (e) {
        startFailed(e);
        return false;
      } finally {
        startingRef.current = false;
        setStarting(null);
      }
    },
    [openLog, startEmpty],
  );

  /**
   * "Do a past workout". Reads the past log (its exercises, set counts and targets; never its numbers) and starts it
   * again: instead of the planned workout `replacesWorkoutId` (Swap), or with null as an ordinary unplanned log (a rest
   * day's "Log a workout": nothing is replaced or marked Swapped). True when it started (the sheet can close).
   */
  const startPast = useCallback(
    async (pastLogId: string, replacesWorkoutId: string | null): Promise<boolean> => {
      if (startingRef.current) return false;
      if (!isFree()) return false;
      startingRef.current = true;
      setStarting(`past:${pastLogId}`);
      try {
        const source = await within(fetchLog(pastLogId), DETAIL_WAIT_MS);
        // Only exercises the client can still log (the save refuses a log naming any other, for good).
        const usable = source
          ? await within(fetchUsableExercises(source.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId))), DETAIL_WAIT_MS)
          : null;
        if (!source || !usable) {
          Alert.alert(PAST_FAILED);
          return false;
        }
        if (!canSwapFromPast(source, usable)) {
          Alert.alert(PAST_NOTHING_LEFT);
          return false;
        }
        const log = await beginPast(source, replacesWorkoutId, usable);
        openLog(log.id);
        return true;
      } catch (e) {
        startFailed(e);
        return false;
      } finally {
        startingRef.current = false;
        setStarting(null);
      }
    },
    [beginPast, isFree, openLog],
  );

  /**
   * "From your coach" (or a Changed row's "Coach’s version"): the coach's planned workout `plan` as written, done today
   * instead of `replacesWorkoutId` (Swap), or with null as an extra workout. The planned workout keeps its own day.
   * True when it started (the sheet can close).
   */
  const startCoachPlan = useCallback(
    async (plan: WorkoutDoc, replacesWorkoutId: string | null): Promise<boolean> => {
      if (startingRef.current) return false;
      if (!isFree()) return false;
      startingRef.current = true;
      setStarting(`coach:${plan.id}`);
      try {
        const log = await beginCoachPlan(plan, replacesWorkoutId);
        openLog(log.id);
        return true;
      } catch (e) {
        startFailed(e);
        return false;
      } finally {
        startingRef.current = false;
        setStarting(null);
      }
    },
    [beginCoachPlan, isFree, openLog],
  );

  /**
   * Start on a card showing the workout `swap` chosen for the planned workout `plannedId` (swapped, not started yet),
   * logged as a swap of `plannedId`. `source` is the card's: the chosen workout as read, null when it is gone, undefined
   * while not read yet (then the phone's saved copy, else the server's within DETAIL_WAIT_MS, is used, so a quick tap
   * or no signal still starts it). The server's newest copy is read meanwhile: a coach workout's alongside the start's
   * own checks (as startPlanned does), a past one's before it starts; either falls back to the copy in hand.
   * True when it started.
   */
  const startSwapped = useCallback(
    async (plannedId: string, swap: PlannedSwap, source: SwapSource | null | undefined): Promise<boolean> => {
      if (startingRef.current) return false;
      if (swappedStartStep(source) === 'gone') {
        Alert.alert(PAST_FAILED);
        return false;
      }
      if (!isFree()) return false;
      startingRef.current = true;
      setStarting(swapSourceKey(swap));
      try {
        const newest = within(fetchSwapSource(swap), DETAIL_WAIT_MS);
        const known = source ?? (await readCachedSwapSource(swap)) ?? (await newest);
        if (!known) {
          Alert.alert(PAST_FAILED);
          return false;
        }
        let log;
        if (known.kind === 'coach') {
          const fallback = known.doc;
          log = await beginCoachPlan(newest.then((s) => (s?.kind === 'coach' ? s.doc : fallback)), plannedId);
        } else {
          const fresh = await newest;
          const past = fresh?.kind === 'past' ? fresh : known;
          if (!canSwapFromPast(past.log, past.usable)) {
            Alert.alert(PAST_NOTHING_LEFT);
            return false;
          }
          log = await beginPast(past.log, plannedId, past.usable);
        }
        openLog(log.id);
        return true;
      } catch (e) {
        startFailed(e);
        return false;
      } finally {
        startingRef.current = false;
        setStarting(null);
      }
    },
    [beginCoachPlan, beginPast, isFree, openLog],
  );

  /**
   * Start on a workout the client added to a rest day, on its day. `source` as for startSwapped: what the card read, null
   * when it is gone, undefined while not read (then the phone's saved copy, else the server's within DETAIL_WAIT_MS). The
   * server's newest copy is used when it answers in time. "Build my own" starts blank. True when it started.
   */
  const startAdded = useCallback(
    async (added: AddedWorkout, source: SwapSource | null | undefined): Promise<boolean> => {
      if (startingRef.current) return false;
      if (inProgress?.addedWorkoutId === added.id) {
        openLog(inProgress.id);
        return true;
      }
      const ref = addedSourceRef(added);
      if (ref && swappedStartStep(source) === 'gone') {
        Alert.alert(PAST_FAILED);
        return false;
      }
      if (!isFree()) return false;
      startingRef.current = true;
      setStarting(`added:${added.id}`);
      try {
        let from: AddedStartFrom | Promise<AddedStartFrom>;
        if (!ref) from = { kind: 'blank', name: added.name };
        else {
          const newest = within(fetchAddedSource(ref), DETAIL_WAIT_MS);
          const known = source ?? (await readAddedSources())[swapSourceKey(ref)] ?? (await newest);
          if (!known) {
            Alert.alert(PAST_FAILED);
            return false;
          }
          if (known.kind === 'coach') from = newest.then((s) => (s?.kind === 'coach' ? s : known));
          else {
            const fresh = await newest;
            const past = fresh?.kind === 'past' ? fresh : known;
            if (!canSwapFromPast(past.log, past.usable)) {
              Alert.alert(PAST_NOTHING_LEFT);
              return false;
            }
            from = past;
          }
        }
        const log = await beginAdded(added.id, from);
        openLog(log.id);
        return true;
      } catch (e) {
        startFailed(e);
        return false;
      } finally {
        startingRef.current = false;
        setStarting(null);
      }
    },
    [beginAdded, inProgress, isFree, openLog],
  );

  /**
   * Resume a log in progress that may not be this phone's own (an extra workout or a swap started on another phone, or
   * before a reinstall): the phone's own opens at once; any other is taken over from the server first, as Start does
   * for a planned workout, so the logging screen never says it isn't open on this phone.
   */
  const resumeLog = useCallback(
    async (logId: string) => {
      if (inProgress?.id === logId) {
        openLog(logId);
        return;
      }
      if (startingRef.current || !isFree()) return;
      startingRef.current = true;
      setStarting(`resume:${logId}`);
      try {
        const log = await takeOver();
        openLog(log.id);
      } catch (e) {
        // Forgotten, so finished just now by the take-over (code review of #99): its summary, not "Couldn't open".
        if (e instanceof NothingToResume && e.finishedId === logId) openSummary(logId);
        // Else no signal, or it ended elsewhere (the two look the same here): the card refreshes on the next load.
        else Alert.alert(PAST_FAILED);
      } finally {
        startingRef.current = false;
        setStarting(null);
      }
    },
    [inProgress, isFree, openLog, openSummary, takeOver],
  );

  return { starting, inProgress, isFree, openLog, openSummary, startPlanned, startAnyTime, startUnplanned, startPast, startCoachPlan, startSwapped, startAdded, resumeLog };
}
