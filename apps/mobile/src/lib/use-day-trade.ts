import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createDayTrade, type DayUndo } from './day-trade';
import { swapWorkoutDays } from './workout-swap-api';

/** Trading two days' workouts (day-trade.ts) for a screen: `trade`, and the Undo bar to show (null: none). */
export function useDayTrade() {
  const [undo, setUndo] = useState<DayUndo | null>(null);
  const [made] = useState(() =>
    createDayTrade({
      swap: swapWorkoutDays,
      onUndo: setUndo,
      screenReader: () => AccessibilityInfo.isScreenReaderEnabled(),
      announce: (words) => AccessibilityInfo.announceForAccessibility(words),
    }),
  );
  useEffect(() => made.stopTimer, [made]);
  return { undo, trade: made.trade, dismissUndo: made.dismissUndo };
}
