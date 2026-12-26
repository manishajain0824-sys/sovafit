// The sheets and dialogs open over the app (every <Modal>, components/ui/app-modal.tsx), for the one page that must be
// above them all ("One quick thing"): it hears when one opens, and can put those open now aside and bring them back.
export function createOpenSheets() {
  const opened = new Set<() => void>();
  const sheets = new Set<(aside: boolean) => void>();
  const on = <T>(set: Set<T>, f: T) => {
    set.add(f);
    return () => void set.delete(f);
  };
  return {
    /** A sheet is on screen until the returned function is called; told when to step aside and when to come back. */
    open(onAside: (aside: boolean) => void): () => void {
      const close = on(sheets, onAside);
      opened.forEach((f) => f());
      return close;
    },
    onOpened: (f: () => void) => on(opened, f),
    /** Puts the sheets open now aside. One opened later (Delete account's own question) isn't touched. */
    putAside: () => [...sheets].forEach((f) => f(true)),
    bringBack: () => [...sheets].forEach((f) => f(false)),
  };
}

export const openSheets = createOpenSheets();
