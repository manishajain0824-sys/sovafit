// The Workouts tab's saved week, kept ready by Today (26 Dec): a client who has not opened Workouts this week and
// then loses signal used to get a spinner and an error there. After Today has loaded with signal, this reads the same
// week the Workouts tab reads and saves it, but only when no copy of this week is saved or the saved one is older than
// 12 hours. Pure (the reads and the save are passed in), so it is unit tested; week-warm-run.ts wires the real ones.
// A workout that reaches the server finished, reopened ("Add missed sets") or discarded makes the saved copy out of
// date whatever its age: `changed` reads the week again at once (the upload just proved there is signal), and a read
// that fails stays owed for the next try.
import { startOfWeek, type IsoDate } from '@caltracker/shared';
import { isNoSignal } from './network-failure';
import type { SaveLogResult } from './log-sync';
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
 * `warm(today)` is Today's call. `warm.changed(today)` is for a workout that has just reached the server finished,
 * reopened or discarded: it reads the week again even when the saved copy is young; while that has not worked, every
 * later call tries again.
 */
export type WeekWarmer = ((today: IsoDate) => Promise<WeekWarmResult>) & { changed: (today: IsoDate) => Promise<WeekWarmResult> };

/**
 * One warmer for the app: `warm(today)` never throws and never shows anything. It saves nothing when
 *  - the saved copy is fresh ('fresh': no server read at all),
 *  - any part of the week could not be read, or the phone refused the write ('failed', then a 5 minute wait),
 *  - someone else (or nobody) is signed in by the time the answer is here ('user_changed'), or
 *  - the Workouts tab saved its own copy while this one was being read ('newer_saved').
 */
export function createWeekWarmer(deps: WeekWarmDeps): WeekWarmer {
  let running = false;
  let failedAt: number | null = null;
  let failedFor: string | null = null;
  // A workout changed on the server at `owedAt`: only this warmer's own read begun after that settles it. A copy the
  // Workouts tab saved later does not: nothing says when its read began, and one begun before the change shows the
  // week as it was (27 Dec). One more read here costs little; a week missing a finished workout stays wrong for hours.
  let owedAt: number | null = null;
  let owedFor: string | null = null;
  const warm = async (today: IsoDate): Promise<WeekWarmResult> => {
    if (running) return 'busy';
    running = true;
    let uid: string | null = null;
    try {
      uid = deps.userId();
      if (!uid) return 'signed_out';
      const startedAt = deps.now();
      if (failedFor === uid && failedAt !== null && startedAt - failedAt >= 0 && startedAt - failedAt < WEEK_WARM_RETRY_MS) return 'waiting';
      const weekStart = startOfWeek(today);
      const before = await deps.readSaved();
      const owed = owedFor === uid && owedAt !== null;
      if (!owed && weekCopyIsFresh(before, weekStart, startedAt)) return 'fresh';
      const plan = await deps.fetchWeek(weekStart, today);
      if (deps.userId() !== uid) return 'user_changed';
      const saved = await deps.readSaved();
      if (deps.userId() !== uid) return 'user_changed';
      if (saved && saved.weekStart === weekStart && typeof saved.savedAt === 'number' && saved.savedAt >= startedAt) return 'newer_saved';
      if (!(await deps.save(uid, { ...plan, weekStart }))) return 'user_changed';
      failedAt = null;
      // A week read before the workout changed was saved as it was: it stays owed, from now (later than that save).
      if (owedFor === uid && owedAt !== null) owedAt = startedAt >= owedAt ? null : deps.now();
      return 'saved';
    } catch {
      failedAt = deps.now();
      failedFor = uid;
      return 'failed';
    } finally {
      running = false;
    }
  };
  const changed = (today: IsoDate): Promise<WeekWarmResult> => {
    const uid = deps.userId();
    if (!uid) return Promise.resolve('signed_out');
    owedFor = uid;
    owedAt = deps.now();
    return warm(today);
  };
  return Object.assign(warm, { changed });
}

/**
 * Which workout saves change what the saved week shows, once they are on the server:
 *  - one the server holds as finished (it applied the phone's finish, or already had one),
 *  - one it holds as discarded, and
 *  - the first save of a workout put back in progress by "Add missed sets" that holds the reopened workout
 *    (`reopened`, with the revision the reopen gave it): the week showed it as done. A save sent before the tap, such
 *    as a finish still uploading, answers with an older revision and leaves the note for the reopened one.
 * An ordinary save of a workout in progress changes nothing there. Kept in memory: a reopened workout that uploads
 * only after the app was closed is picked up by the 12 hour rule instead.
 */
export function createWeekChangeWatch(): { reopened: (logId: string, revision: number) => void; changedBy: (logId: string, result: SaveLogResult) => boolean } {
  const waiting = new Map<string, number>();
  return {
    reopened: (logId, revision) => void waiting.set(logId, revision),
    changedBy: (logId, result) => {
      const reopenedAt = waiting.get(logId);
      // The server now holds the reopened workout, or a later state of it.
      const holdsReopen = reopenedAt !== undefined && result.revision >= reopenedAt;
      if (holdsReopen) waiting.delete(logId);
      return result.status !== 'in_progress' || holdsReopen;
    },
  };
}

/** The app's usual line for "this did not reach the server" (Your week, Meal plan, Recipes, Shopping list). */
export const NO_SIGNAL_LINE = 'No signal. Check your connection and try again.';

/** The Workouts tab's error line when the week can't be read and none is saved: no signal says so; anything else keeps the usual text. */
export function weekLoadErrorText(e: unknown, usual: string): string {
  return isNoSignal(e) ? NO_SIGNAL_LINE : usual;
}
