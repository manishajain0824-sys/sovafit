// Every page now asking "Discard changes?" before it closes (use-discard-guard.ts), for the one trip that must not be
// held up: Delete account from "One quick thing" closes the pop-ups first, and is then never under or behind one.
/** A page that is not being drawn can't answer; the trip goes on after this long anyway. */
export const LET_GO_MS = 500;

/** Told to stop asking, with `done` to call once it has; null: ask again. */
type LetGo = (done: (() => void) | null) => void;

export function createDiscardGuards() {
  const guards = new Map<LetGo, () => void>();
  return {
    /** Listed until the returned function is called. */
    add(letGo: LetGo): () => void {
      guards.set(letGo, () => undefined);
      return () => {
        guards.get(letGo)?.(); // the page has closed: nothing left to wait for
        guards.delete(letGo);
      };
    },
    /** Done once no page open now would ask any more. */
    async letAllGo(): Promise<void> {
      await Promise.all(
        [...guards.keys()].map(
          (f) =>
            new Promise<void>((resolve) => {
              const limit = setTimeout(resolve, LET_GO_MS);
              const done = () => {
                clearTimeout(limit);
                resolve();
              };
              guards.set(f, done);
              f(done);
            }),
        ),
      );
    },
    holdAgain: () => [...guards.keys()].forEach((f) => f(null)),
  };
}

export const discardGuards = createDiscardGuards();
