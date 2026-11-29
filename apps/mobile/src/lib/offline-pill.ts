// The words for the small grey "Offline" pill beside a screen's title (approved less-text board LT9). It replaces the
// offline sentences on Today, Food, Progress, Workouts, History, the sticker book and Community; one tap shows the
// note under the title. Pure, so it is unit tested.

export const OFFLINE_PILL_TEXT = 'Offline';

/** The one line a tap on the pill shows. */
export const OFFLINE_PILL_NOTE = 'Saved on your phone, updates when you’re back online';

/** What a screen reader says for the pill: the label always carries the note, so nobody has to tap to hear it. */
export function offlinePillA11y(open: boolean): { label: string; hint: string; expanded: boolean } {
  return {
    label: `${OFFLINE_PILL_TEXT}. ${OFFLINE_PILL_NOTE}`,
    hint: open ? 'Hides the note' : 'Shows the note under the title',
    expanded: open,
  };
}

/** Community's empty state offline with nothing saved (a cold start): the pill would claim a saved copy. */
export const COMMUNITY_OFFLINE_EMPTY = 'Offline. The community shows when you’re back online.';

/**
 * What Community shows offline: the pill while a saved copy is on screen, the empty-state line when nothing was saved
 * (the pill's "Saved on your phone" would not be true), else nothing.
 */
export function communityOfflineState(p: { ready: boolean; offline: boolean; hasCommunity: boolean }): 'pill' | 'empty' | null {
  if (!p.ready || !p.offline) return null;
  return p.hasCommunity ? 'pill' : 'empty';
}

/** The quiet word beside a screen's title while a saved copy is on screen and the fresh read is on its way (build 18). */
export const UPDATING_TEXT = 'Updating…';
export const UPDATING_A11Y = 'Updating';

/** How long "Updating…" may show before the screen says Offline instead (owner decision, build 18). */
export const UPDATING_CAP_MS = 15_000;

/**
 * What a screen drawn from its saved copy shows beside its title: the Offline pill when the fresh read could not reach
 * the server (it replaces "Updating…"), or when it has been on its way for longer than UPDATING_CAP_MS (`timedOut`; the
 * read keeps going and still replaces the saved copy if it lands), "Updating…" while the fresh read is on its way,
 * else nothing (fresh data is on screen, or the read failed for another reason and the screen shows its error instead).
 */
export function savedCopyStatus(p: { fromSaved: boolean; loading: boolean; offline: boolean; timedOut?: boolean }): 'offline' | 'updating' | null {
  if (p.offline) return 'offline';
  if (!(p.fromSaved && p.loading)) return null;
  return p.timedOut ? 'offline' : 'updating';
}

/**
 * The 15 s cap's timer: `set(true)` runs `onTimeout` after `ms` unless `set(false)` (the read ended) comes first; each
 * new "updating" stretch starts the wait again. Plain timers, so it is unit tested; useSavedCopyStatus wraps it.
 */
export function createUpdatingCap(onChange: (timedOut: boolean) => void, ms: number = UPDATING_CAP_MS) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return {
    set(updating: boolean) {
      if (updating) {
        if (timer || timedOut) return;
        timer = setTimeout(() => {
          timer = null;
          timedOut = true;
          onChange(true);
        }, ms);
        return;
      }
      clear();
      if (timedOut) {
        timedOut = false;
        onChange(false);
      }
    },
    dispose: clear,
  };
}
