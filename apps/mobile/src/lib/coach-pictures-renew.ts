// Keeps the coach's picture links fresh while a screen is open: they last an hour, so a long workout would otherwise
// fall back to the library's pictures when new details open. Loads at once, again shortly before the links run out,
// and when the app comes back to the foreground if they are out or close to it. Never renews in the background.
// Timers, app state and the load are injected, so it is unit tested without a phone.
import type { CoachPictureUrls, CoachPictures } from './coach-pictures';

/** Never sooner than this between tries, so a failing renewal (offline) does not hammer the server. */
export const MIN_RETRY_MS = 60 * 1000;

export function startRenewal(deps: {
  pictures: CoachPictures;
  ids: readonly string[] | null;
  thumbsOnly?: boolean;
  onResult: (found: Record<string, CoachPictureUrls[]>) => void;
  isActive: () => boolean;
  /** Calls back when the app returns to the foreground; returns the unsubscribe. */
  onForeground: (cb: () => void) => () => void;
}): () => void {
  const { pictures, ids, onResult } = deps;
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clear = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  async function run(): Promise<void> {
    clear();
    const found = await pictures.load(ids, { thumbsOnly: deps.thumbsOnly });
    if (!alive) return;
    onResult(found);
    const wait = pictures.renewInMs(ids);
    timer = setTimeout(() => {
      timer = null;
      if (deps.isActive()) void run(); // in the background the foreground event renews instead
    }, Math.max(wait ?? MIN_RETRY_MS, MIN_RETRY_MS));
  }

  const unsubscribe = deps.onForeground(() => {
    if (!alive) return;
    const due = pictures.renewInMs(ids);
    if (due === null || due === 0) void run();
  });
  void run();

  return () => {
    alive = false;
    clear();
    unsubscribe();
  };
}
