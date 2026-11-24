'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';

const EachIds = createContext<ReadonlySet<string>>(new Set());

/** The dumbbell and kettlebell exercises on this screen (loadEachExerciseIds), for useWeightEach below. */
export function WeightEachProvider({ ids, children }: { ids: readonly string[]; children: ReactNode }) {
  const set = useMemo(() => new Set(ids), [ids]);
  return <EachIds.Provider value={set}>{children}</EachIds.Provider>;
}

/** True for a dumbbell or kettlebell exercise: its Weight per side reads "8 lb each", not "/ side" (board WB4). */
export function useWeightEach(exerciseId: string): boolean {
  return useContext(EachIds).has(exerciseId);
}

/** All of them, for a list that maps over exercises (see useWeightEach). */
export function useWeightEachIds(): ReadonlySet<string> {
  return useContext(EachIds);
}
