// The Workouts tab's saved week, kept ready by Today (26 Dec): a client who has not opened Workouts this week and
// then loses signal used to get a spinner and an error there. After Today has loaded with signal, this reads the same
// week the Workouts tab reads and saves it, but only when no copy of this week is saved or the saved one is older than
// 12 hours. Pure (the reads and the save are passed in), so it is unit tested; week-warm-run.ts wires the real ones.
import { startOfWeek, type IsoDate } from '@caltracker/shared';
import { isNoSignal } from './network-failure';
import type { CachedPlan } from './plan-cache';

/** A saved week younger than this is left alone: no reads at all. */
export const WEEK_COPY_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** After a failed try, the next one waits this long (Today reloads often; a failing read must not repeat each time). */
export const WEEK_WARM_RETRY_MS = 5 * 60 * 1000;

/** True when the saved copy is this week's and was saved less than 12 hours ago. A copy with no time (saved by an older app) is not. */
export function weekCopyIsFresh(cached: Pick<CachedPlan, 'weekStart' | 'savedAt'> | null, weekStart: IsoDate, now: number): boolean {
  if (!cached || cached.weekStart !== weekStart || typeof cached.savedAt !== 'number') return false;
  const age = now - cached.savedAt;
  return age >= 0 && age < WEEK_COPY_MAX_AGE_MS;
}

export type WeekWarmDeps = {
  /** Who is signed in now; null when nobody is. */
  userId: () => string | null;
  /** The signed-in person's saved week. */
  readSaved: () => Promise<CachedPlan | null>;
  /** The whole week from the server, every part of it: it throws when any part can't be read (never a partial week). */
  fetchWeek: (weekStart: IsoDate, today: IsoDate) => Promise<Omit<CachedPlan, 'savedAt'>>;
  /** Saves under that person's own key. False: not written, that person is no longer signed in. Throws when the phone refuses the write. */
  save: (userId: string, plan: Omit<CachedPlan, 'savedAt'>) => Promise<boolean>;
  now: () => number;
};

export type WeekWarmResult = 'saved' | 'fresh' | 'busy' | 'waiting' | 'signed_out' | 'user_changed' | 'newer_saved' | 'failed';

/**
 * One warmer for the app: `warm(today)` never throws and never shows anything. It saves nothing when
 *  - the saved copy is fresh ('fresh': no server read at all),
 *  - any part of the week could not be read, or the phone refused the write ('failed', then a 5 minute wait),
 *  - someone else (or nobody) is signed in by the time the answer is here ('user_changed'), or
 *  - the Workouts tab saved its own copy while this one was being read ('newer_saved').
 */
export function createWeekWarmer(deps: WeekWarmDeps): (today: IsoDate) => Promise<WeekWarmResult> {
  let running = false;
  let failedAt: number | null = null;
  let failedFor: string | null = null;
  return async (today) => {
    if (running) return 'busy';
    running = true;
    let uid: string | null = null;
    try {
      uid = deps.userId();
      if (!uid) return 'signed_out';
      const startedAt = deps.now();
      if (failedFor === uid && failedAt !== null && startedAt - failedAt >= 0 && startedAt - failedAt < WEEK_WARM_RETRY_MS) return 'waiting';
      const weekStart = startOfWeek(today);
      if (weekCopyIsFresh(await deps.readSaved(), weekStart, startedAt)) return 'fresh';
      const plan = await deps.fetchWeek(weekStart, today);
      if (deps.userId() !== uid) return 'user_changed';
      const saved = await deps.readSaved();
      if (deps.userId() !== uid) return 'user_changed';
      if (saved && saved.weekStart === weekStart && typeof saved.savedAt === 'number' && saved.savedAt >= startedAt) return 'newer_saved';
      if (!(await deps.save(uid, { ...plan, weekStart }))) return 'user_changed';
      failedAt = null;
      return 'saved';
    } catch {
      failedAt = deps.now();
      failedFor = uid;
      return 'failed';
    } finally {
      running = false;
    }
  };
}

/** The app's usual line for "this did not reach the server" (Your week, Meal plan, Recipes, Shopping list). */
export const NO_SIGNAL_LINE = 'No signal. Check your connection and try again.';

/** The Workouts tab's error line when the week can't be read and none is saved: no signal says so; anything else keeps the usual text. */
export function weekLoadErrorText(e: unknown, usual: string): string {
  return isNoSignal(e) ? NO_SIGNAL_LINE : usual;
}
