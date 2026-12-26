/**
 * Hearts and removed rows still being saved. The main Add food page and the Search foods page each read those lists when
 * they come back into view: they wait for these first, so a change made on one page is never missing on the other.
 */
export const LIST_WRITES_WAIT_MS = 3000;

export function createListWrites(waitMs: number = LIST_WRITES_WAIT_MS) {
  const open = new Set<Promise<void>>();
  return {
    /** Keeps count of a write until it lands or fails; gives the same promise back. */
    track<T>(write: Promise<T>): Promise<T> {
      const done: Promise<void> = write.then(
        () => undefined,
        () => undefined,
      );
      open.add(done);
      void done.then(() => open.delete(done));
      return write;
    },
    /** When every write started before now is over, or after `waitMs` (a slow signal must not hold the lists back). */
    async settled(): Promise<void> {
      if (open.size === 0) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([Promise.all(open), new Promise((r) => (timer = setTimeout(r, waitMs)))]);
      clearTimeout(timer);
    },
  };
}

export const listWrites = createListWrites();
