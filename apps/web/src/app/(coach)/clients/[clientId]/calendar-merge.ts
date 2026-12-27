/**
 * Pure helpers for the client calendar's local list, kept apart so the delete/move race can be unit-tested.
 *
 * A save's server refresh can land after an optimistic Delete yet still include that workout, so fresh server
 * data must not bring back anything deleted here.
 */
export function withoutDeleted<T extends { id: string }>(fresh: readonly T[], deleted: ReadonlySet<string>): T[] {
  return deleted.size === 0 ? [...fresh] : fresh.filter((x) => !deleted.has(x.id));
}

/** The workout Undo/move may act on: never one deleted here, even if it is still in the list or Undo holds a copy. */
export function movableEntry<T extends { id: string }>(items: readonly T[], deleted: ReadonlySet<string>, id: string, known?: T): T | undefined {
  if (deleted.has(id)) return undefined;
  return items.find((x) => x.id === id) ?? known;
}

/**
 * A change made here that the server may not have yet. `show` puts it on the workout as the server last sent it;
 * `entry` is the workout with the change, for one the server's list doesn't have (an add still saving, or an Undo of a
 * move off the days on screen). `saved`: the save has landed, so the server's next list is right without it.
 */
export type UnsavedChange<T> = { key: symbol; id: string; entry: T; show: (x: T) => T; saved: boolean };

/**
 * Fresh server data with the changes still saving on top, oldest first. The refresh after one save (an add) can land
 * while the next one (its move) is still on its way: without this the workout jumped back to its old day, taking its
 * open ⋯ menu with it, until the second save landed.
 */
export function withUnsaved<T extends { id: string }>(fresh: readonly T[], unsaved: readonly UnsavedChange<T>[]): T[] {
  const list = new Map(fresh.map((x) => [x.id, x]));
  for (const change of unsaved) {
    const sent = list.get(change.id);
    list.set(change.id, sent ? change.show(sent) : change.entry);
  }
  return [...list.values()];
}
