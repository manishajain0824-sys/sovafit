// A one-off message for the next page in this tab ("Saved Legs."), e.g. a client's Training tab after a workout's
// "Save" sends the coach back there. Scoped (a client's id), so another client's page never shows it. sessionStorage,
// so it never reaches another tab; storage that is blocked (a private window) just means no message.

const key = (scope: string) => `sovafit:flash:${scope}`;

/** Leaves `message` for the next page of `scope` that takes it. */
export function setFlash(scope: string, message: string): void {
  try {
    window.sessionStorage.setItem(key(scope), message);
  } catch {
    // No storage: no message.
  }
}

/** The message left for `scope`, once (it is cleared), or null. */
export function takeFlash(scope: string): string | null {
  try {
    const message = window.sessionStorage.getItem(key(scope));
    if (message !== null) window.sessionStorage.removeItem(key(scope));
    return message;
  } catch {
    return null;
  }
}
