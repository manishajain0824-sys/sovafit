import type { WorkoutDoc } from '@caltracker/shared';

/**
 * The Planner's whole-day swap (plan §4, frames 8-9): one pending change at a time, shown in the Save bar and saved
 * only on Save (no scope question: it is always for this program only). Two kinds:
 * - `days`: trade two days of one week (swap_program_days, one transaction).
 * - `library`: put a copy of a Library workout on one program day (saveSlotCopy: copy, then point the day at it).
 * Nothing reaches the database before Save; Discard (or leaving the program) drops the pending swap.
 */
export type DaySwap = (
  | { kind: 'days'; programId: string; week: number; dayA: number; dayB: number }
  | { kind: 'library'; programId: string; week: number; day: number; slotId: string; doc: WorkoutDoc }
) & {
  /** The picker's "today" warning for this swap (TODAY_SWAP_POLICY 'warn'), repeated in the Save bar. */
  note?: string | null;
};

export type DaySwapState = { pending: DaySwap | null; saving: boolean };
export type DaySwapAction = { type: 'pick'; swap: DaySwap } | { type: 'discard' } | { type: 'saveStart' } | { type: 'saveEnd'; ok: boolean };

export const NO_DAY_SWAP: DaySwapState = { pending: null, saving: false };

const isDay = (d: number) => Number.isInteger(d) && d >= 1 && d <= 7;

/** While a swap saves, picks and Discard are ignored, so what was sent is what the screen shows. */
export function daySwapReducer(s: DaySwapState, a: DaySwapAction): DaySwapState {
  switch (a.type) {
    case 'pick': {
      if (s.saving) return s;
      const w = a.swap;
      if (w.kind === 'days') {
        if (w.dayA === w.dayB || !isDay(w.dayA) || !isDay(w.dayB)) return s;
        // One order, so "Day 4 and Day 2" and "Day 2 and Day 4" are the same change.
        return { ...s, pending: { ...w, dayA: Math.min(w.dayA, w.dayB), dayB: Math.max(w.dayA, w.dayB) } };
      }
      return isDay(w.day) ? { ...s, pending: w } : s;
    }
    case 'discard':
      return s.saving ? s : NO_DAY_SWAP;
    case 'saveStart':
      return s.pending && !s.saving ? { ...s, saving: true } : s;
    case 'saveEnd':
      // A failed save keeps the swap to try again; one that worked is gone (the server's days now show it).
      return !s.saving ? s : a.ok ? NO_DAY_SWAP : { ...s, saving: false };
  }
}

/** The days a pending swap changes, in its week. */
export const swapDays = (w: DaySwap): number[] => (w.kind === 'days' ? [w.dayA, w.dayB] : [w.day]);

/** Whether the pending swap changes this program week's day. */
export const swapTouches = (w: DaySwap | null, programId: string | undefined, week: number, day: number | null): boolean =>
  w !== null && day !== null && w.programId === programId && w.week === week && swapDays(w).includes(day);

type Slot = { id: string; week: number; day: number; workoutId: string; workoutName: string };

/** The program's days as they will be after the pending swap, for the screen only (the server's days are untouched). */
export function applyDaySwap<S extends Slot>(slots: readonly S[], w: DaySwap | null, programId: string | undefined): S[] {
  if (!w || w.programId !== programId) return [...slots];
  if (w.kind === 'library') {
    return slots.map((s) => (s.id === w.slotId && s.week === w.week ? { ...s, workoutId: w.doc.id, workoutName: w.doc.name } : s));
  }
  return slots.map((s) => {
    if (s.week !== w.week) return s;
    if (s.day === w.dayA) return { ...s, day: w.dayB };
    if (s.day === w.dayB) return { ...s, day: w.dayA };
    return s;
  });
}

/** The Save bar's name for the pending swap (Luis: "Day 2 and Day 4"); the week is named when another week is shown. */
export function swapLabel(w: DaySwap, shownWeek: number): string {
  const what = w.kind === 'days' ? `Day ${w.dayA} and Day ${w.dayB}` : `Day ${w.day}: ${w.doc.name}`;
  return w.week === shownWeek ? what : `Week ${w.week}, ${what}`;
}

// ---- Swapping a client's today (owner decision pending) ----------------------------------------------------------

/**
 * What a swap does when one of its days is some client's today and they haven't logged it yet. Live Sync never
 * removes today's existing workout, so the moved-in workout can be added next to it: two workouts today.
 * - allow: no warning.
 * - warn: an inline warning in the picker; the swap can still be picked.
 * - block: the option is disabled, with the reason.
 * Owner decision pending: change it only here.
 */
export type TodaySwapPolicy = 'allow' | 'warn' | 'block';
export const TODAY_SWAP_POLICY: TodaySwapPolicy = 'warn';

/** Per program day of the week (1-7): how many clients have it as today and haven't logged it. */
export type TodayClients = Readonly<Record<number, number>>;

export type TodayCheck = { disabled: boolean; message: string | null };

/** "Day 2 is today for 1 client who hasn’t logged it yet" / "… 3 clients who haven’t …". */
const todayPart = (day: number, n: number) =>
  `Day ${day} is today for ${n} ${n === 1 ? 'client who hasn’t' : 'clients who haven’t'} logged it yet`;

/** The days of a swap that are some client's unlogged today, with how many clients, in day order. */
export function todayDaysOf(days: readonly number[], today: TodayClients): { day: number; clients: number }[] {
  return [...new Set(days)].sort((a, b) => a - b).flatMap((day) => ((today[day] ?? 0) > 0 ? [{ day, clients: today[day]! }] : []));
}

/** What the picker shows for an option that changes `days`, under `policy`. */
export function todaySwapCheck(policy: TodaySwapPolicy, days: readonly number[], today: TodayClients): TodayCheck {
  const hit = todayDaysOf(days, today);
  if (policy === 'allow' || hit.length === 0) return { disabled: false, message: null };
  const what = hit.map((h) => todayPart(h.day, h.clients)).join('; ');
  return policy === 'block'
    ? { disabled: true, message: `Can’t swap: ${what}.` }
    : { disabled: false, message: `${what}. Swapping can give them two workouts today.` };
}

/** A date (YYYY-MM-DD) in a time zone; null for an unknown zone. */
export function dateIn(zone: string, now: Date): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return null;
  }
}

/**
 * A client's today as Live Sync sees it (client_today): their zone, else the workspace's coach's, else the day after
 * UTC's today (the latest date that can be today anywhere). 'UTC' is the column default, so it counts as not set.
 */
export function clientToday(zones: readonly (string | null | undefined)[], now: Date): string {
  for (const z of zones) {
    if (!z || z === 'UTC') continue;
    const d = dateIn(z, now);
    if (d) return d;
  }
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString().slice(0, 10);
}

/** The program week and day (1-based) a date falls on for an assignment starting `start`; null before the start. */
export function programDayOn(start: string, date: string): { week: number; day: number } | null {
  const diff = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
  if (!Number.isFinite(diff) || diff < 0) return null;
  return { week: Math.floor(diff / 7) + 1, day: (diff % 7) + 1 };
}
