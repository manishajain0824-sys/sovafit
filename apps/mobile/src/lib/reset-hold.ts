// While a client sets a new password from an emailed link (app/app/reset.tsx), the link signs the phone in before the
// password is saved. If the app's session listener reacted to that, the root layout would move to Today and close the
// reset screen, and a refused save (same password, weak, expired) would then sign out with no message shown (phone
// check of #623, 19 Dec 2026). So the reset screen holds the listener: sign-in events are not applied while held, and
// when the hold ends the session provider re-reads the real session once.

let holds = 0;
const listeners = new Set<() => void>();

/** True while a reset screen is mid-save or showing "Password set": the session listener must not apply events. */
export const resetHeld = (): boolean => holds > 0;

/** Starts a hold; call the returned function once to end it (extra calls do nothing). */
export function holdSessionForReset(): () => void {
  holds += 1;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    holds -= 1;
    if (holds === 0) listeners.forEach((l) => l());
  };
}

/** The session provider asks to be told when the last hold ends, to re-read the session. */
export function onResetReleased(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
