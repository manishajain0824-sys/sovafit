// A one-off message for the next page in this tab ("Saved Legs."), e.g. the client's Training tab after a workout's
// "Save" sends the coach back there. sessionStorage, so it never reaches another tab; storage that is blocked (a
// private window) just means no message.

const KEY = 'sovafit:flash';

/** Leaves `message` for the next page that takes it. */
export function setFlash(message: string): void {
  try {
    window.sessionStorage.setItem(KEY, message);
  } catch {
    // No storage: no message.
  }
}

/** The message left for this page, once (it is cleared), or null. */
export function takeFlash(): string | null {
  try {
    const message = window.sessionStorage.getItem(KEY);
    if (message !== null) window.sessionStorage.removeItem(KEY);
    return message;
  } catch {
    return null;
  }
}
