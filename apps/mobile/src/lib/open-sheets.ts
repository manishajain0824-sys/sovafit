// The sheets and dialogs open over the app (every <Modal>, components/ui/app-modal.tsx), for the one page that must be
// above them all ("One quick thing"): it hears when one opens, and can put those open now aside and bring them back.
/** iOS always says a sheet has gone; if it ever didn't, the page above opens after this long anyway. */
export const GONE_MS = 1000;

/** Told to step aside with `gone` to call once it has left the screen; null: come back. */
type OnAside = (gone: (() => void) | null) => void;

export function createOpenSheets() {
  const opened = new Set<() => void>();
  const sheets = new Map<OnAside, () => void>();
  const covers = new Set<object>();
  return {
    /** A sheet, dialog or page above them is up (components/edge-back leaves the screen under it alone). */
    any: (): boolean => sheets.size > 0 || covers.size > 0,
    /** The page above all sheets ("One quick thing"): counts for any(), but is not a sheet. */
    cover(): () => void {
      const c = {};
      covers.add(c);
      return () => void covers.delete(c);
    },
    /** A sheet is on screen until the returned function is called; told when to step aside and when to come back. */
    open(onAside: OnAside): () => void {
      sheets.set(onAside, () => undefined);
      opened.forEach((f) => f());
      return () => {
        sheets.get(onAside)?.(); // closed while it was leaving: nothing left to wait for
        sheets.delete(onAside);
      };
    },
    onOpened(f: () => void): () => void {
      opened.add(f);
      return () => void opened.delete(f);
    },
    /**
     * Puts the sheets open now aside, and is done once they have all left the screen: iOS loses the page under a sheet
     * when another page opens while the sheet is still leaving. One opened later (Delete account's own question) isn't
     * touched.
     */
    async putAside(): Promise<void> {
      const leaving = [...sheets.keys()].map(
        (f) =>
          new Promise<void>((done) => {
            const limit = setTimeout(done, GONE_MS);
            const gone = () => {
              clearTimeout(limit);
              done();
            };
            sheets.set(f, gone);
            f(gone);
          }),
      );
      await Promise.all(leaving);
    },
    bringBack: () => [...sheets.keys()].forEach((f) => f(null)),
  };
}

export const openSheets = createOpenSheets();
