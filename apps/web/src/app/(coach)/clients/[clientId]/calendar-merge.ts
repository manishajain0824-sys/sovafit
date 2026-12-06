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
