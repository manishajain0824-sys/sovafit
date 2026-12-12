/** What the Planner's analytics cover in program mode: the shown week, or every week of the program. */
export type ProgramScope = 'week' | 'full';

export const parseScope = (v: string | undefined): ProgramScope => (v === 'full' ? 'full' : 'week');

/** How often each workout is done in the scope (a workout on two days counts twice). */
export function slotOccurrences(slots: readonly { week: number; workoutId: string }[], scope: ProgramScope, week: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of slots) if (scope === 'full' || s.week === week) out.set(s.workoutId, (out.get(s.workoutId) ?? 0) + 1);
  return out;
}
