// Logger v2: Finish workout on the last step (owner, 1 Dec 2026). With sets still not ticked anywhere in the workout,
// a confirm box (the app's Alert, as the classic logger's leave prompt) asks first; with everything ticked, none.
// Skip superset (head coach, 3 Dec 2026) shows on every superset: on the last page it finishes the workout through
// this same flow, leaving the superset's sets unticked exactly as an earlier Skip superset does.
// Pure, so tested.
import type { Stop } from '@caltracker/shared';

export type FinishPrompt = { title: string; body: string; confirm: string; cancel: string };

/** The confirm box for `open` sets not ticked; null when there are none (Finish goes straight to the finish sheet). */
export function finishPrompt(open: number): FinishPrompt | null {
  if (open <= 0) return null;
  return {
    title: `Finish with ${open} ${open === 1 ? 'set' : 'sets'} not ticked?`,
    body: 'Unticked sets won’t be saved as done.',
    confirm: 'Finish workout',
    cancel: 'Keep going',
  };
}

export type SupersetSkip = { to: 'step'; stop: Stop; label: string } | { to: 'finish'; label: string } | null;

/** A superset's Skip: on to `nextPage` (shared skipSupersetStop), or, with no page after it, Finish workout. Read only
 *  never finishes from Skip. A single exercise has none. `label` is for VoiceOver. */
export function supersetSkip(p: { superset: boolean; readOnly: boolean; nextPage: Stop | null; nextPageName: string | null }): SupersetSkip {
  if (!p.superset) return null;
  if (p.nextPage) return { to: 'step', stop: p.nextPage, label: p.nextPageName ? `Skip superset, go to ${p.nextPageName}` : 'Skip superset' };
  return p.readOnly ? null : { to: 'finish', label: 'Skip superset, finish workout' };
}

/** The finish flow (Finish workout, or Skip superset on the last superset). It cancels a pending "Moving to … Stay"
 *  first, so the screen never slides to another step behind the confirm box or the finish sheet; then it asks
 *  (finishPrompt) when `open` sets are not ticked, else finishes. */
export function startFinish(open: number, h: { cancelMove: () => void; finish: () => void; ask: (p: FinishPrompt) => void }): void {
  h.cancelMove();
  const p = finishPrompt(open);
  if (p) h.ask(p);
  else h.finish();
}
