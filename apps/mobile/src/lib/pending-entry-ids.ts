import { randomUUID } from 'expo-crypto';

/**
 * The id of the entry being logged, made once (not inside the save call) and kept until that save is confirmed:
 * tapping Save again after a lost reply sends the same id, so saveMyMetric changes that entry instead of adding a
 * second one.
 *
 * Which id a Save gets, in this order:
 * 1. the id remembered for this metric AND this date (the date of that id's last Save attempt), also after the sheet
 *    was closed and opened again;
 * 2. the id already used for this metric in the sheet as it is open now: changing the date there and saving again
 *    moves that entry, as it always did;
 * 3. a new one.
 * So after a fresh open an id is never reused for another date: Monday's weight whose reply was lost is not moved to
 * Tuesday by Tuesday's save (it would be gone from Monday without a word). The worst case left is a second entry the
 * client can see and delete.
 */
export function makePendingEntryIds(make: () => string = randomUUID) {
  /** `<metric>|<date>` of an id's last Save attempt -> the id. Lives until the save is confirmed. */
  const kept = new Map<string, string>();
  /** metric -> the id in use in the sheet as it is open now. */
  const inUse = new Map<string, string>();
  const forget = (map: Map<string, string>, gone: (id: string) => boolean) => {
    for (const [k, id] of map) if (gone(id)) map.delete(k);
  };
  return {
    /** The id to send for this metric saved for this date. Call it once per Save attempt, with the date being saved. */
    idFor(key: string, date: string): string {
      const at = `${key}|${date}`;
      const exact = kept.get(at);
      const id = exact ?? inUse.get(key) ?? make();
      // An id is remembered for the date of its last attempt only: the entry, if it landed, is there now.
      if (!exact) forget(kept, (x) => x === id);
      kept.set(at, id);
      inUse.set(key, id);
      return id;
    },
    /** The save of the entry with this id was confirmed. By the id that was sent, never by metric: changing an older
     *  entry, or a late reply from an earlier sheet, must not end the id of another entry still being logged. */
    saved(id: string): void {
      forget(kept, (x) => x === id);
      forget(inUse, (x) => x === id);
    },
    /**
     * The sheet opens (again): nothing is "in use" yet. An id whose entry the list already shows did save, so the
     * next one logged is a new entry. Every other id stays for its metric and date: its save may have landed without
     * the reply (the sheet said "Could not save"), and a new id would then make a second entry of the same value.
     */
    opened(shownEntryIds: Iterable<string>): void {
      inUse.clear();
      const shown = new Set(shownEntryIds);
      forget(kept, (x) => shown.has(x));
    },
  };
}

export type PendingEntryIds = ReturnType<typeof makePendingEntryIds>;

const kept = new Map<string, PendingEntryIds>();

/**
 * The ids for one person in one workspace, kept while the app runs: closing the sheet and opening it again (or the
 * screen making a new sheet) keeps them. Never shared between two people on one phone: the other person could not
 * save under an id that is already someone else's entry. `owner` null (nobody signed in): nothing is kept.
 */
export function pendingEntryIdsFor(owner: string | null, make?: () => string): PendingEntryIds {
  if (!owner) return makePendingEntryIds(make);
  let ids = kept.get(owner);
  if (!ids) {
    ids = makePendingEntryIds(make);
    kept.set(owner, ids);
  }
  return ids;
}
