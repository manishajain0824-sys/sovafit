// Keeps the coach's picture links fresh while a screen is open: they last an hour, so a long workout would otherwise
// fall back to the library's pictures when new details open. Loads at once, again shortly before the links run out,
// and when the app comes back to the foreground if they are out or close to it. Never renews in the background.
// Timers, app state and the load are injected, so it is unit tested without a phone.
import type { CoachPicture, CoachPictures } from './coach-pictures';

/** Never sooner than this between tries when links are due. */
export const MIN_RETRY_MS = 60 * 1000;
/** After a failed read or signing: wait 1, 2, 4, 8 minutes, then 15 at most. */
export const RETRY_BACKOFF_MS = [1, 2, 4, 8, 15].map((m) => m * 60 * 1000);

export function startRenewal(deps: {
  pictures: CoachPictures;
  ids: readonly string[] | null;
  thumbsOnly?: boolean;
  onResult: (found: Record<string, CoachPicture[]>) => void;
  isActive: () => boolean;
  /** Calls back when the app returns to the foreground; returns the unsubscribe. */
  onForeground: (cb: () => void) => () => void;
}): () => void {
  const { pictures, ids, onResult } = deps;
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0; // in a row
  let lastOk = false;
  let running = false;

  const clear = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  async function run(): Promise<void> {
    // One run at a time (a timer and a foreground event can arrive together after the phone wakes): a second
    // timer would be lost and keep polling after the screen is gone.
    if (running || !alive) return;
    running = true;
    clear();
    let result: Awaited<ReturnType<CoachPictures['loadWithStatus']>>;
    try {
      result = await pictures.loadWithStatus(ids, { thumbsOnly: deps.thumbsOnly });
    } finally {
      running = false;
    }
    const { pictures: found, ok } = result;
    if (!alive) return;
    onResult(found);
    lastOk = ok;
    failures = ok ? 0 : failures + 1;
    // Success with nothing signed (the coach has no pictures of these): nothing to renew, so no timer at all.
    const wait = ok ? pictures.renewInMs(ids, deps.thumbsOnly) : RETRY_BACKOFF_MS[Math.min(failures, RETRY_BACKOFF_MS.length) - 1];
    if (wait === null) return;
    clear();
    timer = setTimeout(() => {
      timer = null;
      if (deps.isActive()) void run(); // in the background the foreground event renews instead
    }, ok ? Math.max(wait, MIN_RETRY_MS) : wait);
  }

  const unsubscribe = deps.onForeground(() => {
    if (!alive) return;
    // Back in the foreground: retry after a failure, or renew links that are out or close to it. Nothing otherwise.
    if (!lastOk || pictures.renewInMs(ids, deps.thumbsOnly) === 0) void run();
  });
  void run();

  return () => {
    alive = false;
    clear();
    unsubscribe();
  };
}
