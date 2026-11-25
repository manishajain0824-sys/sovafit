// Keeps the lock-screen workout card (iOS Live Activity) in step with the workout, both ways:
//   * whenever the active log changes (a set ticked or typed in the app, a set added), the card's plan is worked out
//     again (lock-card-model.ts) and handed to Swift, which shows its first step without a queued ✓;
//   * ✓ taps on the lock screen wait in a queue on the phone (App Group). On open, on return to the app, and the
//     moment one is tapped while the app runs, they are applied through markDone, the same path as the in-app ✓, and
//     upload with the usual sync (offline too);
//   * the card ends when the workout is finished (or finished automatically), discarded, held by the coach, when
//     the client signs out, or when "Lock-screen card" is switched off in Profile.
// No rest timer: the card goes straight to the next set.
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { AppState } from 'react-native';
import type { ProgressionHistory, WorkoutLogDoc } from '@caltracker/shared';
import { fetchLastResults, fetchProgression, type LastResults } from './log-api';
import { applyLockTicks, lockCardPlan, parseLockTicks } from './lock-card-model';
import { lockCardNative } from './lock-card-native';
import { useLockCardPref } from './lock-card-pref';
import { useActiveLog } from './use-active-log';
import { useUnits } from './use-units';

/** Typing in a box changes the log on every key: wait for a pause before redrawing the card. */
const SHOW_AFTER_MS = 250;

export function LockCardBridge(): JSX.Element | null {
  if (!lockCardNative.available) return null;
  return <Bridge />;
}

function Bridge(): null {
  const { log, ready, markDone, heldByOther } = useActiveLog();
  const units = useUnits();
  const { on } = useLockCardPref();
  const live = log !== null && log.status === 'in_progress' && !heldByOther ? log : null;

  // Last time and Auto progression, as the logging screen reads them, so ✓ saves the numbers the app shows.
  const exerciseKey = useMemo(
    () => (live ? [...new Set(live.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)))].sort().join(',') : ''),
    [live],
  );
  const workoutId = live?.workoutId ?? null;
  const [last, setLast] = useState<LastResults>({});
  const [history, setHistory] = useState<ProgressionHistory>({});
  useEffect(() => {
    if (!exerciseKey) return;
    let alive = true;
    fetchLastResults(exerciseKey.split(','))
      .then((r) => alive && setLast(r))
      .catch(() => undefined); // only a hint, like on the logging screen
    if (workoutId) {
      fetchProgression(workoutId, exerciseKey.split(','))
        .then((h) => alive && setHistory(h))
        .catch(() => undefined);
    }
    return () => {
      alive = false;
    };
  }, [exerciseKey, workoutId]);

  // ---- Lock-screen ✓s into the log ----
  const liveRef = useRef(live);
  liveRef.current = live;
  const planInputs = useRef({ units, on, last, history });
  planInputs.current = { units, on, last, history };
  const draining = useRef<Promise<void> | null>(null);
  const drain = useCallback((): Promise<void> => {
    if (draining.current) return draining.current;
    const run = async () => {
      // Again while ticks keep arriving (a tap during the last round).
      for (let round = 0; round < 5; round += 1) {
        const ticks = parseLockTicks(lockCardNative.pendingTicks());
        if (ticks.length === 0) return;
        if (!liveRef.current) {
          // No workout open here to take them (finished, discarded, another phone): nothing they can tick.
          if (ready) lockCardNative.clearTicks(ticks.map((t) => t.id));
          return;
        }
        const r: { handled: string[]; log: WorkoutLogDoc | null } = { handled: [], log: null };
        await markDone((l) => {
          const applied = applyLockTicks(l, ticks);
          r.handled = applied.handled;
          r.log = applied.log;
          return applied.log;
        });
        // Show the card for the log with these ticks in it BEFORE they leave the queue: until then Swift skips them
        // by their set, so the card never steps back to a set already logged (the app may be in the background,
        // where the redraw below waits for its timer).
        const { units: u, on: shownOn, last: l, history: h } = planInputs.current;
        const plan = r.log && u && shownOn ? lockCardPlan(r.log, u, l, h, Date.now()) : null;
        if (plan) await lockCardNative.show(JSON.stringify(plan));
        lockCardNative.clearTicks(r.handled);
      }
    };
    const p = run().finally(() => {
      draining.current = null;
    });
    draining.current = p;
    return p;
  }, [markDone, ready]);

  useEffect(() => {
    if (!ready) return;
    void drain();
    const off = lockCardNative.onTick(() => void drain());
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void drain();
    });
    return () => {
      off();
      sub.remove();
    };
  }, [ready, drain, live?.id]);

  // ---- The card ----
  const shown = useRef(false);
  // Signed out (this signed-in area closes): no card for the next person.
  useEffect(() => () => void lockCardNative.end(), []);
  useEffect(() => {
    if (!ready || on === null) return;
    if (!live || !on || units === null) {
      // Nothing to show: end any card (also one left from before the app was closed).
      if (live === null || !on) {
        shown.current = false;
        void lockCardNative.end();
      }
      return;
    }
    const t = setTimeout(() => {
      const plan = lockCardPlan(live, units, last, history, Date.now());
      if (!plan) {
        shown.current = false;
        void lockCardNative.end();
        return;
      }
      shown.current = true;
      void lockCardNative.show(JSON.stringify(plan));
    }, shown.current ? SHOW_AFTER_MS : 0);
    return () => clearTimeout(t);
  }, [ready, on, live, units, last, history]);

  return null;
}
