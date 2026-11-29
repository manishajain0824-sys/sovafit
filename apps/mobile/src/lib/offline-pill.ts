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

/**
 * What a screen drawn from its saved copy shows beside its title: the Offline pill when the fresh read could not reach
 * the server (it replaces "Updating…"), "Updating…" while the fresh read is still on its way, else nothing (fresh data
 * is on screen, or the read failed for another reason and the screen shows its error instead).
 */
export function savedCopyStatus(p: { fromSaved: boolean; loading: boolean; offline: boolean }): 'offline' | 'updating' | null {
  if (p.offline) return 'offline';
  return p.fromSaved && p.loading ? 'updating' : null;
}
