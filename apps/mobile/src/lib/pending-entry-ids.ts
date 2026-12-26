import { randomUUID } from 'expo-crypto';

/**
 * The id of the entry being logged, made once (not inside the save call) and kept until that save is confirmed:
 * tapping Save again after a lost reply sends the same id, so saveMyMetric changes that entry instead of adding a
 * second one.
 */
export function makePendingEntryIds(make: () => string = randomUUID) {
  const ids = new Map<string, string>();
  return {
    idFor(key: string): string {
      let id = ids.get(key);
      if (!id) {
        id = make();
        ids.set(key, id);
      }
      return id;
    },
    saved(key: string): void {
      ids.delete(key);
    },
    /**
     * The sheet opens (again). An id whose entry the list already shows did save, so the next one logged is a new
     * entry. Every other id stays: its save may have landed without the reply (the sheet said "Could not save"), and
     * a new id would then make a second entry of the same value.
     */
    opened(shownEntryIds: Iterable<string>): void {
      const shown = new Set(shownEntryIds);
      for (const [key, id] of ids) if (shown.has(id)) ids.delete(key);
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
