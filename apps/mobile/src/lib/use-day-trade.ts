import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createDayTrade, type DayUndo } from './day-trade';
import { localToday } from '@caltracker/shared';
import { swapWorkoutDays } from './workout-swap-api';
import { fetchPlannedBetween } from './workouts-api';

/** Trading two days' workouts (day-trade.ts) for a screen: `trade`, and the Undo bar to show (null: none). */
export function useDayTrade() {
  const [undo, setUndo] = useState<DayUndo | null>(null);
  const [made] = useState(() =>
    createDayTrade({
      swap: swapWorkoutDays,
      read: async (from, to) => {
        const planned = await fetchPlannedBetween(from, to);
        return { today: localToday(), rows: planned.map((w) => ({ id: w.doc.id, scheduledOn: w.scheduledOn })) };
      },
      onUndo: setUndo,
      screenReader: () => AccessibilityInfo.isScreenReaderEnabled(),
      announce: (words) => AccessibilityInfo.announceForAccessibility(words),
    }),
  );
  useEffect(() => made.stopTimer, [made]);
  return { undo, trade: made.trade, dismissUndo: made.dismissUndo, startUndoTimer: made.startUndoTimer };
}
