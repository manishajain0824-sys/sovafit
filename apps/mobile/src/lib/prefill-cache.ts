// Last time and Auto progression for the workout open now, fetched once and shared by the logging screen and the
// lock-screen card (lock-card-bridge.tsx), so the card's ✓ saves exactly the numbers the logger pre-fills. Kept per
// workout log (a new workout starts fresh, so "last time" includes the one just finished); a failed fetch is forgotten
// so the next caller tries again.
import type { ProgressionHistory } from '@caltracker/shared';
import { fetchLastResults, fetchProgression, type LastResults } from './log-api';
import { flagsRevision } from './my-flags-api';

const lastCache = new Map<string, Promise<LastResults>>();
const progressionCache = new Map<string, Promise<ProgressionHistory>>();
let cachedLog: string | null = null;

function forLog(logId: string): void {
  if (cachedLog === logId) return;
  cachedLog = logId;
  lastCache.clear();
  progressionCache.clear();
}

function remember<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  const known = cache.get(key);
  if (known) return known;
  const p = load();
  cache.set(key, p);
  p.catch(() => {
    if (cache.get(key) === p) cache.delete(key);
  });
  return p;
}

/** Last time for these exercises (sorted, comma-joined ids), for the workout log `logId`. */
export function lastResultsFor(logId: string, exerciseKey: string): Promise<LastResults> {
  forLog(logId);
  return remember(lastCache, exerciseKey, () => fetchLastResults(exerciseKey.split(',')));
}

/** Auto progression history for a planned workout's exercises, for the workout log `logId`. */
export function progressionFor(logId: string, workoutId: string, exerciseKey: string): Promise<ProgressionHistory> {
  forLog(logId);
  return remember(progressionCache, `${workoutId}|${exerciseKey}|${flagsRevision()}`, () => fetchProgression(workoutId, exerciseKey.split(',')));
}
