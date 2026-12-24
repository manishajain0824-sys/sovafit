// Trade two days' workouts by dragging (Luis #50, owner approved 10 Dec 2026): in the Workouts week strip, long-press a
// day that has a workout and drag it onto another day; the two days' workouts trade places (the server's
// swap_workout_days does the write, and refuses what is checked here too). Pure rules, no React.
//
// Who may drag, and where it may land (#71: past days and done days never change):
//   * the coach's swap switch (the same allowSwap the Swap sheet uses) must be on;
//   * the day dragged needs a workout, none of them started, done or swapped, and not before today;
//   * the target is any other day from today on, a rest day too (the workout just moves there), none of its workouts
//     started, done or swapped.
import { addDays, startOfWeek, type IsoDate } from '@caltracker/shared';

export type DragWorkout = { id: string; scheduledOn: IsoDate };

export type DayDragContext = {
  today: IsoDate;
  /** The coach's swap switch (use-workout-swap's allowSwap). */
  allowSwap: boolean;
  week: readonly DragWorkout[];
  /** Planned workout ids that were started or finished (own log), or swapped for a log: they keep their day. */
  locked: ReadonlySet<string>;
};

export type DragBlock = 'switch-off' | 'past' | 'empty' | 'done' | 'same-day';

/** Ids of the workouts that must not move: have a status (started or done) or a swap log. */
export function lockedWorkoutIds(week: readonly DragWorkout[], statuses: Readonly<Record<string, unknown>>, swaps: Readonly<Record<string, unknown>>): Set<string> {
  return new Set(week.filter((w) => statuses[w.id] || swaps[w.id]).map((w) => w.id));
}

/** Why `day` can't be picked up, or null when it can be dragged. */
export function dragBlock(day: IsoDate, c: DayDragContext): DragBlock | null {
  if (!c.allowSwap) return 'switch-off';
  if (day < c.today) return 'past';
  const mine = c.week.filter((w) => w.scheduledOn === day);
  if (mine.length === 0) return 'empty';
  if (mine.some((w) => c.locked.has(w.id))) return 'done';
  return null;
}

/** Why `from` can't be dropped on `to`, or null when the two days may trade. */
export function dropBlock(from: IsoDate, to: IsoDate, c: DayDragContext): DragBlock | null {
  const pick = dragBlock(from, c);
  if (pick) return pick;
  if (from === to) return 'same-day';
  if (to < c.today) return 'past';
  if (c.week.some((w) => w.scheduledOn === to && c.locked.has(w.id))) return 'done';
  return null;
}

/** The week with the two days' workouts traded (a rest day on one side: the other's workouts just move there). */
export function swapDays<T extends { scheduledOn: IsoDate }>(week: readonly T[], a: IsoDate, b: IsoDate): T[] {
  return week.map((w) => (w.scheduledOn === a ? { ...w, scheduledOn: b } : w.scheduledOn === b ? { ...w, scheduledOn: a } : w));
}

/** How long the undo bar stays after a drag (ms): longer than the Swap sheet's 1.4 s, as the finger has just lifted off a strip. */
export const dayUndoWindowMs = (screenReader: boolean): number => (screenReader ? 14000 : 6000);

/** Undo is the same trade again: swapping A and B twice puts everything back. */
export const undoDaySwap = (s: { a: IsoDate; b: IsoDate }): { a: IsoDate; b: IsoDate } => ({ a: s.a, b: s.b });

export type DayBox = { date: IsoDate; x: number; y: number; width: number; height: number };

/** How far past a chip's edge a finger still counts as on it (px), so a fast drag doesn't miss. */
export const DROP_SLOP = 6;

/** The day whose chip is under the finger (window coordinates), or null. */
export function dayAt(px: number, py: number, boxes: readonly DayBox[]): IsoDate | null {
  const hit = boxes.find(
    (b) => px >= b.x - DROP_SLOP && px <= b.x + b.width + DROP_SLOP && py >= b.y - DROP_SLOP && py <= b.y + b.height + DROP_SLOP,
  );
  return hit?.date ?? null;
}

/** What the undo bar says: "Moved Fri to Sat" for a rest-day target, else "Swapped Tue and Fri". */
export function daySwapMessage(a: IsoDate, b: IsoDate, week: readonly DragWorkout[], dow: (d: IsoDate) => string): string {
  const aHad = week.some((w) => w.scheduledOn === a);
  const bHad = week.some((w) => w.scheduledOn === b);
  if (aHad && bHad) return `Swapped ${dow(a)} and ${dow(b)}`;
  return aHad ? `Moved ${dow(a)} to ${dow(b)}` : `Moved ${dow(b)} to ${dow(a)}`;
}

/** The days the strip shows as drop targets while `from` is dragged: every other day that may take it. */
export function dropTargets(from: IsoDate, weekStart: IsoDate, c: DayDragContext): IsoDate[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).filter((d) => dropBlock(from, d, c) === null);
}

/** One way to move `from`'s workout without dragging: a screen-reader action or a "Move to…" button. */
export type DayMoveOption = { date: IsoDate; name: string; label: string };

/** The non-drag choices for `from` ("Swap with Fri" when that day has a workout, else "Move to Sat"); empty when it can't move. */
export function dayMoveOptions(from: IsoDate, weekStart: IsoDate, c: DayDragContext, dow: (d: IsoDate) => string): DayMoveOption[] {
  return dropTargets(from, weekStart, c).map((date) => moveOption(date, c.week, dow));
}

const moveOption = (date: IsoDate, week: readonly { scheduledOn: IsoDate }[], dow: (d: IsoDate) => string): DayMoveOption => ({
  date,
  name: `swap:${date}`,
  label: week.some((w) => w.scheduledOn === date) ? `Swap with ${dow(date)}` : `Move to ${dow(date)}`,
});

/** The day a screen-reader action name points at (null for any other action). */
export const moveOptionDate = (name: string): IsoDate | null => (name.startsWith('swap:') ? name.slice(5) : null);

/** What the server answered to swap_workout_days: its error code (and message), kept so the screen can say why. */
export type SwapDaysFailure = { code?: string | null; message?: string | null };

/** Whether the server said no (nothing was traded), rather than no answer coming back, when nobody knows. */
export function daySwapRefused(e: unknown): boolean {
  const { code, message } = (typeof e === 'object' && e !== null ? e : {}) as SwapDaysFailure;
  return code === 'PT429' || code === '42501' || code === '22023' || (typeof message === 'string' && /\bclient_paused\b/.test(message));
}

/**
 * What the days say about trading `a` and `b`, asked when they held `before`: 'ready' (as then), 'made' (they already
 * traded places) or 'changed' (anything else, such as a workout the coach added meanwhile).
 */
export function tradeState(before: readonly DragWorkout[], now: readonly DragWorkout[], a: IsoDate, b: IsoDate): 'ready' | 'made' | 'changed' {
  const on = (list: readonly DragWorkout[], d: IsoDate) =>
    list
      .filter((w) => w.scheduledOn === d)
      .map((w) => w.id)
      .sort()
      .join();
  if (on(now, a) === on(before, a) && on(now, b) === on(before, b)) return 'ready';
  return on(now, a) === on(before, b) && on(now, b) === on(before, a) ? 'made' : 'changed';
}

/** The words for a refused or failed trade; `undoing` says "undo" where the trade itself isn't the thing the person did. */
export function daySwapFailure(e: unknown, undoing: boolean): string {
  const { code, message } = (typeof e === 'object' && e !== null ? e : {}) as SwapDaysFailure;
  if (code === 'PT429' || (typeof message === 'string' && /\bclient_paused\b/.test(message))) {
    return 'Your account is paused, so workouts can’t be moved. Please contact your coach.';
  }
  if (code === '42501') return 'Your coach has turned off swapping days, so this can’t be done.';
  if (code === '22023') {
    return undoing
      ? 'Couldn’t undo: one of those days has passed or was already started, so the workouts stay where they are.'
      : 'That can’t move: a day has passed or its workout was already started or finished.';
  }
  return undoing ? 'Couldn’t undo. Check your connection and try again.' : 'Couldn’t swap the days. Check your connection and try again.';
}

// ---- The Swap page (MJ, 24 Dec 2026): pick a day to trade with today, or drag any raised day onto another ------------

/**
 * Why two days can't trade, whichever of them was picked up, or null. dropBlock wants a workout on the day dragged, so a
 * rest day is asked from the other side: the same trade.
 */
export function tradeBlock(a: IsoDate, b: IsoDate, c: DayDragContext): DragBlock | null {
  return c.week.some((w) => w.scheduledOn === a) ? dropBlock(a, b, c) : dropBlock(b, a, c);
}

/**
 * The Swap page's days of this Mon–Sun week: `pickable` may trade with today; `raised` are today and every later day that
 * may trade with some other one. None when today can't trade at all.
 */
export function swapPageDays(c: DayDragContext): { raised: IsoDate[]; pickable: IsoDate[] } {
  const monday = startOfWeek(c.today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => d >= c.today);
  const open = (a: IsoDate) => days.filter((b) => tradeBlock(a, b, c) === null);
  const pickable = open(c.today);
  return { raised: pickable.length > 0 ? days.filter((d) => open(d).length > 0) : [], pickable };
}

/** A raised row's screen-reader actions: every raised day it may trade with, worded as on the week strip. */
export function dayTradeOptions(from: IsoDate, c: DayDragContext, dow: (d: IsoDate) => string): DayMoveOption[] {
  return swapPageDays(c)
    .raised.filter((d) => tradeBlock(from, d, c) === null)
    .map((d) => moveOption(d, c.week, dow));
}

const andList = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** The bottom button and the line under it while `day` is picked: every workout of both days moves, so all are named. */
export function dayTradeWords(
  day: IsoDate,
  today: IsoDate,
  week: readonly { name: string; scheduledOn: IsoDate }[],
  dow: (d: IsoDate) => string,
): { button: string; line: string } {
  const names = (d: IsoDate) => week.filter((w) => w.scheduledOn === d).map((w) => w.name);
  const moves = (list: string[], to: string) => `${andList(list)} ${list.length === 1 ? 'moves' : 'move'} to ${to}.`;
  const [ours, theirs] = [names(today), names(day)];
  const line = [ours.length > 0 ? moves(ours, dow(day)) : null, theirs.length > 0 ? moves(theirs, 'today') : 'Today becomes a rest day.'];
  return { button: moveOption(day, week, dow).label, line: line.filter(Boolean).join(' ') };
}

/** The line under the title while days can be moved; with null (today is a rest day now) only its first half. */
export const swapPageIntro = (todayName: string | null): string =>
  `Hold a day and drag it onto another to swap them${todayName === null ? '' : `, or pick a workout to do instead of ${todayName}`}.`;

/** The Swap page's day column: 52 pt, and wider at large text so "Today" never breaks in the middle of the word. */
export const swapDayWidth = (fontScale: number): number => Math.max(52, Math.ceil(40 * fontScale));

/**
 * The room under the Swap page's button, the same for the sentence and the Undo line, so the button stays put: two lines
 * of words, and at large text the Undo tap area (44, or as tall as its word) too, which goes under them there.
 */
export const swapLineHeight = (fontScale: number): number => Math.ceil(2 * 18 * fontScale) + (fontScale > 1.3 ? Math.max(44, Math.ceil(18 * fontScale) + 2) : 0);
