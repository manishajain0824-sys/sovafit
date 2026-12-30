// The added workouts a trade of two days moves, as the server has them now: for the Swap page's days, and to check a trade
// against after a lost answer or before Undo (day-trade.ts). Throws when they can't be read: the days are then unknown,
// never empty, and the saved copy won't do.
import { localToday, type IsoDate } from '@caltracker/shared';
import { fetchAddedWorkouts, readStartedAdded } from './added-workouts-api';
import { addedToShow, type AddedWorkout, type StartedAdded } from './added-workouts-logic';
import { extrasForDays, type ExtraLog, type LocalLogs } from './extra-logs';
import { fetchExtraLogs } from './log-api';

export type AddedDays = { rows: readonly AddedWorkout[]; started: StartedAdded; extras: readonly ExtraLog[] };

export async function fetchAddedDays(today: IsoDate = localToday()): Promise<AddedDays> {
  const [rows, started, extras] = await Promise.all([fetchAddedWorkouts(today), readStartedAdded(), fetchExtraLogs(today, today)]);
  return { rows, started, extras };
}

/** The ones that show on those days, by the same rule as the tabs. */
export function addedOnDays(added: AddedDays, p: { today: IsoDate; local: LocalLogs; from: IsoDate; to: IsoDate }): AddedWorkout[] {
  const logIds = new Set(extrasForDays(added.extras, p.local, p.today, p.today).map((x) => x.id));
  return addedToShow(added.rows, { today: p.today, local: p.local, started: added.started, logIds }).filter((a) => a.day >= p.from && a.day <= p.to);
}
