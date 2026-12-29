/** Someone else's message: which one, and when it was sent. */
export type SeenMessage = { id: string; createdAt: string };

/** Whether `a` still has to be marked once `b` was. Two messages can carry the same time, so the id decides then. */
const isNewer = (a: SeenMessage | null, b: SeenMessage | null): boolean =>
  a !== null && (b === null || (a.id !== b.id && Date.parse(a.createdAt) >= Date.parse(b.createdAt)));

/**
 * Marks an open conversation read: once when it opens, then only when someone else has written since the last mark that
 * worked. A mark that failed counts as not done, so the next look (a message, the live channel joining, the window
 * waking up) tries again. One mark runs at a time; a look during it is answered when it is finished.
 */
export function createReadMarker({ mark, canMark }: { mark: () => Promise<boolean>; canMark: () => boolean }) {
  let marked = false;
  let upTo: SeenMessage | null = null;
  let newest: SeenMessage | null = null;
  let running = false;
  let lookAgain = false;

  const look = () => {
    if (running) {
      lookAgain = true;
      return;
    }
    if (!canMark() || (marked && !isNewer(newest, upTo))) return;
    running = true;
    const latest = newest;
    void mark()
      .catch(() => false)
      .then((ok) => {
        running = false;
        if (ok) {
          marked = true;
          upTo = latest;
        }
        const again = lookAgain;
        lookAgain = false;
        if (again) look();
      });
  };

  /** The conversation is on screen with these messages from others (any order, any part of them). */
  return (theirs: readonly SeenMessage[]): void => {
    for (const m of theirs) if (isNewer(m, newest)) newest = { id: m.id, createdAt: m.createdAt };
    look();
  };
}
