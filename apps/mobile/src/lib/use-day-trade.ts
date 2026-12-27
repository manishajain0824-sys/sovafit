import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createDayTrade, type DayUndo } from './day-trade';
import { localToday } from '@caltracker/shared';
import { addedOnDays, fetchAddedDays } from './added-days';
import { useActiveLog } from './use-active-log';
import { swapWorkoutDays } from './workout-swap-api';
import { fetchPlannedBetween } from './workouts-api';

/** Trading two days' workouts (day-trade.ts) for a screen: `trade`, and the Undo bar to show (null: none). */
export function useDayTrade() {
  const [undo, setUndo] = useState<DayUndo | null>(null);
  const { log, pending, finishedLog } = useActiveLog();
  const local = useRef({ log, pending, finishedLog });
  local.current = { log, pending, finishedLog };
  const [made] = useState(() =>
    createDayTrade({
      swap: swapWorkoutDays,
      read: async (from, to) => {
        const today = localToday();
        const [planned, added] = await Promise.all([fetchPlannedBetween(from, to), fetchAddedDays(today)]);
        const mine = addedOnDays(added, { today, local: local.current, from, to });
        // The workouts the client added move with their day too.
        return { today, rows: [...planned.map((w) => ({ id: w.doc.id, scheduledOn: w.scheduledOn })), ...mine.map((a) => ({ id: a.id, scheduledOn: a.day }))] };
      },
      onUndo: setUndo,
      screenReader: () => AccessibilityInfo.isScreenReaderEnabled(),
      announce: (words) => AccessibilityInfo.announceForAccessibility(words),
    }),
  );
  useEffect(() => made.stopTimer, [made]);
  return { undo, trade: made.trade, dismissUndo: made.dismissUndo, startUndoTimer: made.startUndoTimer };
}
