// Trading two days' workouts, for the week strip and the Swap page: one trade at a time, then Undo, for a while or (the Swap page) until dismissed.
// No React here (use-day-trade.ts wires it up); the rules and words are day-swap-logic.ts's.
import type { IsoDate } from '@caltracker/shared';
import { daySwapFailure, daySwapRefused, dayUndoWindowMs, swapDays, tradeState, type DragWorkout } from './day-swap-logic';
import { PICK_GONE, pickedWorkoutGone, type PlannedSwap } from './workout-swap-logic';

// MJ's words, 24 Dec 2026.
const PLAN_CHANGED = 'Your plan changed, so nothing was moved.';

export type DayUndo = {
  a: IsoDate;
  b: IsoDate;
  message: string;
  /** The days as the trade left them: Undo moves nothing when they hold anything else. */
  rows: readonly DragWorkout[];
  /** The workouts picked instead of a traded one: the server forgot them with the trade, so Undo stores them again. */
  picks: readonly PlannedSwap[];
  /** Undone already but for the picks: the next Undo only stores those, and the days on the screen stay. */
  daysBack?: boolean;
};
/** `days` after a failure: as before, traded all the same (only a pick is missing), or unknown (no answer, no read). */
export type DayTradeResult = { ok: true } | { ok: false; message: string; days: 'before' | 'traded' | 'unknown' };
export type DayTrade = {
  a: IsoDate;
  b: IsoDate;
  /** Undo is the same trade again. */
  undoing: boolean;
  /** What the Undo bar says. */
  message: string;
  /** The workouts on the screen when asked, before the trade shows. */
  before: readonly DragWorkout[];
  /** The Swap page's Undo being used: its days are checked first, and its picks stored again. */
  undo?: DayUndo | null;
  /** The workouts picked instead of a planned one now, for Undo. */
  picks?: readonly PlannedSwap[];
  /** Stores picks again; throws when it can't. */
  restore?: (picks: readonly PlannedSwap[]) => Promise<void>;
  /** Undo stays until dismissed or the next trade (the Swap page), instead of going after a while. */
  keepUndo?: boolean;
  /** Shows the trade at once; returns how to put it back when the server refuses. */
  show?: () => () => void;
  /** Runs after the server answered, either way: its days are the truth. */
  after?: () => void;
};

export function createDayTrade(host: {
  swap: (a: IsoDate, b: IsoDate) => Promise<void>;
  /** The server's workouts from one day to another, and today's date now. */
  read: (from: IsoDate, to: IsoDate) => Promise<{ today: IsoDate; rows: readonly DragWorkout[] }>;
  onUndo: (undo: DayUndo | null) => void;
  screenReader: () => Promise<boolean>;
  announce: (words: string) => void;
}) {
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // The Undo on offer now.
  let offered: DayUndo | null = null;
  // A failed Undo on offer again, whose time starts once its message was read (startUndoTimer).
  let held: DayUndo | null = null;
  // The trades that got no answer: each may have been made, and the same trade again would swap back. Until the days were
  // read and hold what the screen shows, nothing is sent. Its picks are kept, as the server may have forgotten them.
  let unsure: { a: IsoDate; b: IsoDate; picks: readonly PlannedSwap[] }[] = [];
  const stopTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const offer = (undo: DayUndo | null) => {
    offered = undo;
    host.onUndo(undo);
  };
  const dismissUndo = () => {
    stopTimer();
    offer(null);
  };
  /** A kept Undo has no timer. `words`: what a screen reader hears, if anything. */
  const startTimer = (undo: DayUndo, keep: boolean | undefined, words: string | null) =>
    void host
      .screenReader()
      .catch(() => false)
      .then((on) => {
        // Undone, dismissed or traded again meanwhile: a newer Undo must not end with this one.
        if (offered !== undo) return;
        if (!keep) timer = setTimeout(dismissUndo, dayUndoWindowMs(on));
        if (on && words) host.announce(words);
      });
  /** The message of a failed Undo was closed, or its screen left: from now on that Undo has its usual time. */
  const startUndoTimer = () => {
    const undo = held;
    held = null;
    if (undo && offered === undo) startTimer(undo, false, null);
  };
  // Only the same two days settle it: trading others says nothing about these.
  const samePair = (u: { a: IsoDate; b: IsoDate }, p: DayTrade) => (u.a === p.a && u.b === p.b) || (u.a === p.b && u.b === p.a);
  const settle = (p: DayTrade) => {
    unsure = unsure.filter((u) => !samePair(u, p));
  };
  const doubt = (p: DayTrade, picks: readonly PlannedSwap[]) => {
    settle(p);
    unsure.push({ a: p.a, b: p.b, picks });
  };
  const readDays = (p: DayTrade) => (p.a < p.b ? host.read(p.a, p.b) : host.read(p.b, p.a));

  /** Makes the trade, or finds it made already; 'changed': the days hold something else now, so nothing was sent. */
  const make = async (p: DayTrade, undo: DayUndo | null, picks: readonly PlannedSwap[]): Promise<'made' | 'changed'> => {
    const before = undo?.rows ?? p.before;
    if (unsure.length > 0 || undo) {
      const now = await readDays(p);
      const state = tradeState(before, now.rows, p.a, p.b);
      if (state === 'made') return state;
      // Undone before but for a pick, and traded again since: not this Undo's trade any more.
      if (undo?.daysBack) return 'changed';
      // The words of the server's own refusal.
      if (p.a < now.today || p.b < now.today) throw Object.assign(new Error('day passed'), { code: '22023' });
      // The screen shows other days than these: read again before the next trade too.
      if (state === 'changed') {
        doubt(p, picks);
        return state;
      }
      settle(p);
    }
    try {
      await host.swap(p.a, p.b);
    } catch (e) {
      if (daySwapRefused(e)) throw e;
      doubt(p, picks);
      const now = await readDays(p).catch(() => null);
      if (now && tradeState(before, now.rows, p.a, p.b) === 'made') return 'made';
      if (now) settle(p);
      throw e;
    }
    return 'made';
  };

  /** Null: not made, as another trade is still on its way. */
  const trade = async (p: DayTrade): Promise<DayTradeResult | null> => {
    if (busy) return null;
    busy = true;
    dismissUndo();
    const undo = p.undoing ? (p.undo ?? null) : null;
    const moved = new Set(p.before.filter((w) => w.scheduledOn === p.a || w.scheduledOn === p.b).map((w) => w.id));
    let picks = (p.picks ?? []).filter((s) => moved.has(s.workoutId));
    if (picks.length === 0) picks = (unsure.find((u) => samePair(u, p))?.picks ?? []).filter((s) => moved.has(s.workoutId));
    // Days the screen already shows back (a pick was left to store, or a reload after a lost answer) don't flip.
    const back = undo !== null && (undo.daysBack || tradeState(undo.rows, p.before, p.a, p.b) === 'made');
    const putBack = back ? undefined : p.show?.();
    let result: DayTradeResult = { ok: true };
    let made = false;
    try {
      made = (await make(p, undo, picks)) === 'made';
      if (!made) {
        putBack?.();
        result = { ok: false, message: PLAN_CHANGED, days: 'before' };
      } else {
        settle(p);
        if (undo && undo.picks.length > 0) await p.restore?.(undo.picks);
      }
      if (made && !p.undoing) {
        const next: DayUndo = { a: p.a, b: p.b, message: p.message, rows: swapDays(p.before, p.a, p.b), picks };
        offer(next);
        startTimer(next, p.keepUndo, `${p.message}. Undo is available.`);
      }
    } catch (e) {
      if (!made) putBack?.();
      // Days back but the pick not stored: "try again" stores only the pick, unless its workout is gone.
      const gone = made && pickedWorkoutGone(e);
      result = { ok: false, message: gone ? PICK_GONE : daySwapFailure(made ? null : e, p.undoing), days: made ? 'traded' : unsure.length > 0 && !daySwapRefused(e) ? 'unknown' : 'before' };
      if (undo && !gone && (made || !daySwapRefused(e))) {
        const again = made ? { ...undo, daysBack: true } : undo;
        offer(again);
        if (!p.keepUndo) held = again;
      }
    }
    busy = false;
    p.after?.();
    return result;
  };
  return { trade, dismissUndo, stopTimer, startUndoTimer };
}
