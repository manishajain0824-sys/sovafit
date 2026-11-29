// Today's main list as last read, saved on the phone so a launch draws Today at once and refreshes it in the
// background (build 18 launch speed): today's workouts, the next one (rest day) and today's logs (Done ✓, Resume),
// or the first-time welcome. Only today's copy is ever shown (another day's is ignored). Parsing is tolerant:
// anything unreadable is dropped, and a copy of another shape counts as none. The whole plans stay in the
// todayDetail copy (log-api); this one holds only what the list needs. Pure parts are unit tested.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { IsoDate } from '@caltracker/shared';
import { todayCacheKey } from './device-cache-keys';
import type { LogForDay } from './log-api';
import { isLogForDay } from './plan-cache';
import type { WorkoutSummary } from './workouts';

export type CachedTodayData =
  | { kind: 'first-time'; coachName: string | null }
  | { kind: 'today'; workouts: WorkoutSummary[]; next: WorkoutSummary | null; logs: LogForDay[] };

/** Bumped if the saved shape ever changes, so an old copy is simply not shown. */
const VERSION = 1;

/** `caltracker.today.main.<userId>` (forgotten on Sign out). */
export const todayMainKey = (userId: string) => todayCacheKey('main', userId);

function summary(v: unknown): WorkoutSummary | null {
  const w = v as Partial<WorkoutSummary> | null;
  if (typeof w !== 'object' || w === null) return null;
  if (typeof w.id !== 'string' || typeof w.name !== 'string' || typeof w.scheduledOn !== 'string') return null;
  const day = w.programDay;
  return {
    id: w.id,
    name: w.name,
    scheduledOn: w.scheduledOn,
    exerciseCount: typeof w.exerciseCount === 'number' && Number.isFinite(w.exerciseCount) ? w.exerciseCount : 0,
    programName: typeof w.programName === 'string' ? w.programName : null,
    programDay: day && typeof day.week === 'number' && typeof day.day === 'number' ? { week: day.week, day: day.day } : null,
  };
}

export function serializeToday(today: IsoDate, data: CachedTodayData): string {
  return JSON.stringify({ v: VERSION, date: today, data });
}

/** Today's saved list, or null when there is none, it is from another day, or it is unreadable. */
export function parseCachedToday(raw: string | null, today: IsoDate): CachedTodayData | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { v?: unknown; date?: unknown; data?: unknown } | null;
    if (typeof v !== 'object' || v === null || v.v !== VERSION || v.date !== today) return null;
    const d = v.data as { kind?: unknown; coachName?: unknown; workouts?: unknown; next?: unknown; logs?: unknown } | null;
    if (typeof d !== 'object' || d === null) return null;
    if (d.kind === 'first-time') return { kind: 'first-time', coachName: typeof d.coachName === 'string' ? d.coachName : null };
    if (d.kind !== 'today' || !Array.isArray(d.workouts)) return null;
    const workouts = d.workouts.map(summary);
    // A workout that can't be read would be missing from the list: show nothing saved rather than a wrong day.
    if (workouts.some((w) => w === null)) return null;
    return {
      kind: 'today',
      workouts: workouts as WorkoutSummary[],
      next: d.next == null ? null : summary(d.next),
      logs: Array.isArray(d.logs) ? d.logs.filter(isLogForDay) : [],
    };
  } catch {
    return null;
  }
}

export async function readCachedTodayData(userId: string, today: IsoDate): Promise<CachedTodayData | null> {
  try {
    return parseCachedToday(await AsyncStorage.getItem(todayMainKey(userId)), today);
  } catch {
    return null;
  }
}

/** Best effort: the copy on the phone is only a head start. */
export async function cacheTodayData(userId: string, today: IsoDate, data: CachedTodayData): Promise<void> {
  try {
    await AsyncStorage.setItem(todayMainKey(userId), serializeToday(today, data));
  } catch {
    // keep going
  }
}

/** How long a plan Today has just read is used as is by Start, instead of reading it again. */
export const PLAN_REUSE_MS = 2 * 60 * 1000;

/**
 * Start reuses the whole plan Today read moments ago (online) instead of waiting for the server again; an older one,
 * or one only from the phone's copy, is read again (with the saved copy as the fallback, as before).
 */
export function planToReuse<T>(fresh: { at: number; plans: Readonly<Record<string, T>> } | null, workoutId: string, now: number): T | null {
  if (!fresh || now - fresh.at > PLAN_REUSE_MS || now < fresh.at) return null;
  return fresh.plans[workoutId] ?? null;
}
