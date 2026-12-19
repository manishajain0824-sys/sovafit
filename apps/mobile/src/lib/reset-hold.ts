// While a client sets a new password from an emailed link (app/app/reset.tsx), the link signs the phone in before the
// password is saved. If the app's session listener reacted to that, the root layout would move to Today and close the
// reset screen, and a refused save (same password, weak, expired) would then sign out with no message shown (phone
// check of #623, 19 Dec 2026). So the reset screen holds the listener: sign-in events are not applied while held, and
// when the hold ends the session provider re-reads the real session once.

/** A hold never outlives this, even if the save call hangs (security review of #634). */
export const HOLD_LIMIT_MS = 30_000;

let holds = 0;
const listeners = new Set<() => Promise<void> | void>();

/** True while a reset screen is mid-save or showing "Password set": the session listener must not apply events. */
export const resetHeld = (): boolean => holds > 0;

/**
 * Starts a hold. Call the returned function once to end it (extra calls do nothing); it resolves after the session
 * provider has re-read the session, so the caller can navigate on the real state.
 */
export function holdSessionForReset(): () => Promise<void> {
  holds += 1;
  let ended: Promise<void> | null = null;
  const end = (): Promise<void> => {
    if (ended) return ended;
    clearTimeout(timer);
    holds -= 1;
    ended = holds === 0 ? Promise.all([...listeners].map((l) => Promise.resolve().then(l).catch(() => undefined))).then(() => undefined) : Promise.resolve();
    return ended;
  };
  const timer = setTimeout(() => void end(), HOLD_LIMIT_MS);
  return end;
}

/** The session provider asks to be told when the last hold ends, to re-read the session. */
export function onResetReleased(listener: () => Promise<void> | void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The auth listener's decision: apply the event unless a reset screen holds it. Returns whether it was applied. */
export function applyAuthEvent<S>(next: S | null, apply: (s: S | null) => void): boolean {
  if (resetHeld()) return false;
  apply(next);
  return true;
}

/** After a hold: apply the session the client really has now (null after a failed reset). A failed read changes nothing. */
export async function reReadSession<S>(read: () => Promise<{ data: { session: S | null } }>, apply: (s: S | null) => void): Promise<void> {
  try {
    const { data } = await read();
    apply(data.session);
  } catch {
    /* offline or storage trouble: the next auth event or launch settles it */
  }
}
