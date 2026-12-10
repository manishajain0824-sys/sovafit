// Workout swap (head coach, 8 Dec 2026): alternate workouts on a program day, as the program editor keeps them. Pure, so
// it is unit tested; saving goes through setProgramDayAlternates (set_program_day_alternates).

/** One alternate: a library workout a client may do instead on (week, day). */
export type Alternate = { week: number; day: number; position: number; workoutId: string; workoutName: string };

/** Most alternates one day can have (the database refuses more). */
export const ALTERNATES_MAX = 10;

/** The alternates of (week, day), in order. */
export function dayAlternates(list: readonly Alternate[], week: number, day: number): Alternate[] {
  return list.filter((a) => a.week === week && a.day === day).sort((a, b) => a.position - b.position);
}

/**
 * The list after the alternates of (week, day), or of that day in every week 1..weeks (`everyWeek`), became `workouts`
 * (in that order, each once), as set_program_day_alternates stores them.
 */
export function replaceDayAlternates(
  list: readonly Alternate[],
  change: { week: number; day: number; everyWeek: boolean; weeks: number; workouts: ReadonlyArray<{ id: string; name: string }> },
): Alternate[] {
  const seen = new Set<string>();
  const workouts = change.workouts.filter((w) => !seen.has(w.id) && seen.add(w.id));
  const weeks = change.everyWeek ? Array.from({ length: change.weeks }, (_, i) => i + 1) : [change.week];
  const kept = list.filter((a) => a.day !== change.day || !weeks.includes(a.week));
  const added = weeks.flatMap((week) =>
    workouts.map((w, position) => ({ week, day: change.day, position, workoutId: w.id, workoutName: w.name })),
  );
  return [...kept, ...added];
}

/**
 * Whether day `day` has the same alternates in every week as in `week` (and there are some, and more than one week):
 * the "Same alternates on Day N of every week" box starts ticked then.
 */
export function sameEveryWeek(list: readonly Alternate[], week: number, day: number, weeks: number): boolean {
  if (weeks < 2) return false;
  const key = (w: number) => dayAlternates(list, w, day).map((a) => a.workoutId).join(',');
  const mine = key(week);
  if (mine === '') return false;
  for (let w = 1; w <= weeks; w++) if (key(w) !== mine) return false;
  return true;
}
