// Logger v2: Finish workout on the last step (owner, 1 Dec 2026). With sets still not ticked anywhere in the workout,
// a confirm box (the app's Alert, as the classic logger's leave prompt) asks first; with everything ticked, none.
// Pure, so tested.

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
