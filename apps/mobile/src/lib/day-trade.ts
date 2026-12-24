// Trading two days' workouts, for the week strip and the Swap page: one trade at a time, then the Undo bar for a while.
// No React here (use-day-trade.ts wires it up); the rules and words are day-swap-logic.ts's.
import type { IsoDate } from '@caltracker/shared';
import { daySwapFailure, dayUndoWindowMs } from './day-swap-logic';

export type DayUndo = { a: IsoDate; b: IsoDate; message: string };
export type DayTradeResult = { ok: true } | { ok: false; message: string };
export type DayTrade = {
  a: IsoDate;
  b: IsoDate;
  /** Undo is the same trade again. */
  undoing: boolean;
  /** What the Undo bar says. */
  message: string;
  /** Shows the trade at once; returns how to put it back when the server refuses. */
  show?: () => () => void;
  /** Runs before the Undo bar appears (Today reads its workouts again first). */
  settle?: () => Promise<void>;
  /** Runs after the server answered, either way: its days are the truth. */
  after?: () => void;
};

/** The longest a trade waits for `settle`: it is stored already. */
export const SETTLE_MAX_MS = 3000;

export function createDayTrade(host: {
  swap: (a: IsoDate, b: IsoDate) => Promise<void>;
  onUndo: (undo: DayUndo | null) => void;
  screenReader: () => Promise<boolean>;
  announce: (words: string) => void;
}) {
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stopTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const dismissUndo = () => {
    stopTimer();
    host.onUndo(null);
  };

  /** Null: another trade is still on its way, so this one was not made. */
  const trade = async (p: DayTrade): Promise<DayTradeResult | null> => {
    if (busy) return null;
    busy = true;
    dismissUndo();
    const putBack = p.show?.();
    let result: DayTradeResult = { ok: true };
    try {
      await host.swap(p.a, p.b);
      if (p.settle) await Promise.race([p.settle().catch(() => undefined), new Promise<void>((r) => setTimeout(r, SETTLE_MAX_MS))]);
      if (!p.undoing) {
        host.onUndo({ a: p.a, b: p.b, message: p.message });
        void host
          .screenReader()
          .catch(() => false)
          .then((on) => {
            stopTimer();
            timer = setTimeout(dismissUndo, dayUndoWindowMs(on));
            if (on) host.announce(`${p.message}. Undo is available.`);
          });
      }
    } catch (e) {
      putBack?.();
      result = { ok: false, message: daySwapFailure(e, p.undoing) };
    }
    busy = false;
    p.after?.();
    return result;
  };
  return { trade, dismissUndo, stopTimer };
}
