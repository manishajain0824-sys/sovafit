// Keeps the lock-screen workout card (iOS Live Activity; Android's ongoing notification) in step with the workout, both ways:
//   * whenever the active log changes (a set ticked or typed in the app, a set added), the card's plan is worked out
//     again (lock-card-model.ts) and handed to Swift, which shows its first step without a queued ✓;
//   * ✓ taps on the lock screen wait in a queue on the phone. On open (before the auto-finish check: see
//     use-active-log.tsx checkStale), on return to the app, and the moment one is tapped while the app runs, they are
//     applied through markDone, the same path as the in-app ✓, and upload with the usual sync (offline too);
//   * the card ends when the workout is finished (or finished automatically), discarded, held by the coach, when
//     the client signs out, or when "Lock-screen card" is switched off in Profile.
// The pre-fill (last time, Auto progression) is the logging screen's own (prefill-cache.ts), so ✓ on the card saves
// the numbers the logger shows. No rest timer: the card goes straight to the next set.
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { AppState, Platform } from 'react-native';
import { loggerSetValues, resolveSetValues, type ProgressionHistory, type WorkoutLogDoc } from '@caltracker/shared';
import { within } from './active-log-logic';
import type { LastResults } from './log-api';
import { applyLockTicks, lockCardPlan, parseLockTicks } from './lock-card-model';
import { lockCardNative } from './lock-card-native';
import { useLockCardPref } from './lock-card-pref';
import { lastResultsFor, progressionFor } from './prefill-cache';
import { useActiveLog } from './use-active-log';
import { useUnitPrefs } from './use-units';

/** Typing in a box changes the log on every key: wait for a pause before redrawing the card. */
const SHOW_AFTER_MS = 250;
/** Poor signal must not keep the card away: after this, draw it with what the pre-fill has (as the logger does). */
const PREFILL_WAIT_MS = 4000;
/** The Android notification saves what the logger's boxes show, added bodyweight weight too. The iPhone card is unchanged. */
const CARD_PREFILL = Platform.OS === 'android' ? loggerSetValues : resolveSetValues;

export function LockCardBridge(): JSX.Element | null {
  if (!lockCardNative.available) return null;
  return <Bridge />;
}

type Prefill = { key: string; last: LastResults; history: ProgressionHistory };

function Bridge(): null {
  const { log, ready, markDone, heldByOther } = useActiveLog();
  const units = useUnitPrefs();
  const { on } = useLockCardPref();
  const live = log !== null && log.status === 'in_progress' && !heldByOther ? log : null;

  // Last time and Auto progression, shared with the logging screen. The card waits for them (at most
  // PREFILL_WAIT_MS), so its first ✓ never saves numbers the logger would not pre-fill.
  const exerciseKey = useMemo(
    () => (live ? [...new Set(live.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)))].sort().join(',') : ''),
    [live],
  );
  const logId = live?.id ?? null;
  const workoutId = live?.workoutId ?? null;
  const prefillKey = `${logId}|${workoutId}|${exerciseKey}`;
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  useEffect(() => {
    if (!logId || !exerciseKey) return;
    let alive = true;
    void (async () => {
      const [last, history] = await Promise.all([
        within(lastResultsFor(logId, exerciseKey).catch(() => null), PREFILL_WAIT_MS),
        workoutId ? within(progressionFor(logId, workoutId, exerciseKey).catch(() => null), PREFILL_WAIT_MS) : Promise.resolve({}),
      ]);
      if (alive) setPrefill({ key: prefillKey, last: last ?? {}, history: history ?? {} });
      // A slow answer still lands when it comes.
      const lateLast = await lastResultsFor(logId, exerciseKey).catch(() => null);
      const lateHistory = workoutId ? await progressionFor(logId, workoutId, exerciseKey).catch(() => null) : history;
      if (alive && (lateLast !== last || lateHistory !== history)) setPrefill({ key: prefillKey, last: lateLast ?? {}, history: lateHistory ?? {} });
    })();
    return () => {
      alive = false;
    };
  }, [logId, workoutId, exerciseKey, prefillKey]);
  const shownPrefill = prefill?.key === prefillKey ? prefill : null;

  // ---- Lock-screen ✓s into the log ----
  const liveRef = useRef(live);
  liveRef.current = live;
  const planInputs = useRef({ units, on, prefill: shownPrefill });
  planInputs.current = { units, on, prefill: shownPrefill };
  const draining = useRef<Promise<void> | null>(null);
  const drain = useCallback((): Promise<void> => {
    if (draining.current) return draining.current;
    const run = async () => {
      // Again while ticks keep arriving (a tap during the last round).
      for (let round = 0; round < 5; round += 1) {
        const ticks = parseLockTicks(lockCardNative.pendingTicks());
        if (ticks.length === 0) return;
        if (!liveRef.current) {
          // No workout open here to take them. On open, checkStale already put any for the stored workout in before
          // it could be finished automatically, so these belong to a workout that has left the phone.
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
        // Refused (the coach holds it, or it stopped being in progress): leave them for the next open.
        if (r.log === null) return;
        // In the log now: off the queue at once, so a set un-ticked in the app later is never ticked again. Swift keeps
        // skipping their sets until the next plan replaces the current one, so the card never steps back meanwhile.
        lockCardNative.clearTicks(r.handled);
        const { units: u, on: shownOn, prefill: p } = planInputs.current;
        const plan = u && shownOn ? lockCardPlan(r.log, u, p?.last ?? {}, p?.history ?? {}, Date.now(), CARD_PREFILL) : null;
        if (plan) await lockCardNative.show(JSON.stringify(plan));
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

  // Android: a tap on the workout notification opens the logger on that set (the iPhone card opens its own link).
  useEffect(() => lockCardNative.onOpen((target) => router.push(target)), []);

  // ---- The card ----
  const shown = useRef(false);
  // Signed out (this signed-in area closes): no card for the next person.
  useEffect(() => () => void lockCardNative.end(), []);
  useEffect(() => {
    if (!ready || on === null) return;
    if (!live || !on) {
      // Nothing to show: end any card (also one left from before the app was closed).
      shown.current = false;
      void lockCardNative.end();
      return;
    }
    if (units === null || shownPrefill === null) return; // drawn once the pre-fill is known
    const t = setTimeout(
      () => {
        const plan = lockCardPlan(live, units, shownPrefill.last, shownPrefill.history, Date.now(), CARD_PREFILL);
        if (!plan) {
          shown.current = false;
          void lockCardNative.end();
          return;
        }
        shown.current = true;
        void lockCardNative.show(JSON.stringify(plan));
      },
      shown.current ? SHOW_AFTER_MS : 0,
    );
    return () => clearTimeout(t);
  }, [ready, on, live, units, shownPrefill]);

  return null;
}
