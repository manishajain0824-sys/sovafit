import { addDays, compareByLastName, diffDays, isDealtWith, workoutStatus, workoutSwap, type HomeWorkout, type IsoDate, type WorkoutStatus } from '@caltracker/shared';

// "Upcoming workouts" on the redesigned Home and the 7-day Schedule page. Sovafit has no booked sessions or clock
// times: these are the clients' planned workouts, by day.

export const UPCOMING_DAYS = 7;

type Person = { id: string; firstName: string; lastName: string };
export type UpcomingRow = {
  workoutId: string;
  clientId: string;
  clientName: string;
  /** The workout the client will do: the one they swapped to when they chose a swap and haven't done it yet. */
  name: string;
  /** The planned workout's name when the client swapped it for `name`; null otherwise. */
  swappedFrom: string | null;
  date: IsoDate;
  dayLabel: string;
  /** Exercises in the planned workout; null when not known (or swapped: the count would be the planned one's). */
  exercises: number | null;
  /** How long the client's last finished workout of the same name took, in minutes; null when none. */
  lastMinutes: number | null;
  /** The soonest workout still to do. */
  next: boolean;
  done: boolean;
  status: WorkoutStatus;
};
export type UpcomingInput = {
  workouts: readonly HomeWorkout[];
  clients: readonly Person[];
  lastMinutes: ReadonlyMap<string, number>;
  exerciseCounts: ReadonlyMap<string, number>;
  today: IsoDate;
};

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });
const shortDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** "Today", "Tomorrow", "Yesterday", the weekday within the next 6 days, else "Thu 10 Dec". */
export function dayLabel(date: IsoDate, today: IsoDate): string {
  const d = diffDays(today, date);
  if (d === 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  if (d === -1) return 'Yesterday';
  const at = new Date(`${date}T00:00:00Z`);
  return d > 1 && d < UPCOMING_DAYS ? weekday.format(at) : shortDay.format(at).replace(',', '');
}

const workoutKey = (clientId: string, name: string) => `${clientId}|${name.trim().toLowerCase()}`;

/** Each client's latest finished workout duration by workout name, in whole minutes (under a minute: left out). */
export function lastMinutesByWorkout(
  logs: readonly { clientId: string; name: string; startedAt: string; finishedAt: string | null }[],
): Map<string, number> {
  const newest = new Map<string, { at: number; minutes: number }>();
  for (const l of logs) {
    if (!l.finishedAt) continue;
    const at = Date.parse(l.finishedAt);
    const minutes = Math.round((at - Date.parse(l.startedAt)) / 60_000);
    const key = workoutKey(l.clientId, l.name);
    const seen = newest.get(key);
    if (!seen || at > seen.at) newest.set(key, { at, minutes });
  }
  return new Map([...newest].flatMap(([k, v]) => (v.minutes >= 1 ? [[k, v.minutes] as const] : [])));
}

function rowsBetween(input: UpcomingInput, days: number): UpcomingRow[] {
  const byId = new Map(input.clients.map((c) => [c.id, c]));
  const last = addDays(input.today, days - 1);
  return input.workouts
    .flatMap((w) => {
      const client = byId.get(w.clientId);
      if (!client || w.scheduledOn < input.today || w.scheduledOn > last) return [];
      return [{ w, client }];
    })
    .sort((a, b) => a.w.scheduledOn.localeCompare(b.w.scheduledOn) || compareByLastName(a.client, b.client) || a.w.name.localeCompare(b.w.name, 'en'))
    .map(({ w, client }) => {
      // A swap chosen but not done yet: the client will do the workout they swapped to.
      const swap = workoutSwap(w);
      const chosen = swap && !swap.logId ? swap.name : null;
      const name = chosen ?? w.name;
      return {
      workoutId: w.id,
      clientId: client.id,
      clientName: `${client.firstName} ${client.lastName}`.trim() || 'Client',
      name,
      swappedFrom: chosen ? w.name : null,
      date: w.scheduledOn,
      dayLabel: dayLabel(w.scheduledOn, input.today),
      exercises: chosen ? null : (input.exerciseCounts.get(w.id) ?? null),
      lastMinutes: input.lastMinutes.get(workoutKey(client.id, name)) ?? null,
      next: false,
      done: isDealtWith(w),
      status: workoutStatus(w),
      };
    });
}

/** Home's list: workouts still to do from today to 6 days ahead, soonest first; the first is Next. */
export function upcomingRows(input: UpcomingInput): UpcomingRow[] {
  return rowsBetween(input, UPCOMING_DAYS)
    .filter((r) => !r.done)
    .map((r, i) => ({ ...r, next: i === 0 }));
}

const dayDate = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * A Schedule day's heading: "Today", "Tomorrow", else the weekday with its date ("Sunday 6 Dec"), so the workout count
 * after it never reads as a date. `count` is "4 workouts" (null for none).
 */
export function scheduleHeading(date: IsoDate, today: IsoDate, workouts: number): { day: string; count: string | null } {
  const d = diffDays(today, date);
  const day = d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : dayDate.format(new Date(`${date}T00:00:00Z`)).replace(',', '');
  return { day, count: workouts > 0 ? `${workouts} ${workouts === 1 ? 'workout' : 'workouts'}` : null };
}

/** The Schedule page: 7 days from today, each with every planned workout (done ones too). */
export function scheduleDays(input: UpcomingInput): { date: IsoDate; label: string; rows: UpcomingRow[] }[] {
  const rows = rowsBetween(input, UPCOMING_DAYS);
  const nextId = rows.find((r) => !r.done)?.workoutId;
  return Array.from({ length: UPCOMING_DAYS }, (_, i) => {
    const date = addDays(input.today, i);
    return { date, label: dayLabel(date, input.today), rows: rows.filter((r) => r.date === date).map((r) => ({ ...r, next: r.workoutId === nextId })) };
  });
}
