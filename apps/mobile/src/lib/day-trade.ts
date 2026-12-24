// Trading two days' workouts, for the week strip and the Swap page: one trade at a time, then Undo, for a while or (the Swap page) until dismissed.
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
  /** Undo stays until dismissed or the next trade (the Swap page), instead of going after a while. */
  keepUndo?: boolean;
  /** Shows the trade at once; returns how to put it back when the server refuses. */
  show?: () => () => void;
  /** Runs after the server answered, either way: its days are the truth. */
  after?: () => void;
};

export function createDayTrade(host: {
  swap: (a: IsoDate, b: IsoDate) => Promise<void>;
  onUndo: (undo: DayUndo | null) => void;
  screenReader: () => Promise<boolean>;
  announce: (words: string) => void;
}) {
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // The Undo on offer now.
  let offered: DayUndo | null = null;
  const stopTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const dismissUndo = () => {
    stopTimer();
    offered = null;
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
      if (!p.undoing) {
        const undo = { a: p.a, b: p.b, message: p.message };
        offered = undo;
        host.onUndo(undo);
        void host
          .screenReader()
          .catch(() => false)
          .then((on) => {
            // Undone, dismissed or traded again meanwhile: a newer Undo must not end with this one.
            if (offered !== undo) return;
            if (!p.keepUndo) timer = setTimeout(dismissUndo, dayUndoWindowMs(on));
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
