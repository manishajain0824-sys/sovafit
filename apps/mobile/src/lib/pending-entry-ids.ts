import { randomUUID } from 'expo-crypto';

/**
 * The id of the entry being logged, made once (not inside the save call): tapping Save again after a lost reply sends the same id, so saveMyMetric changes that entry instead of adding a second. Each metric has its own; a new one comes after a confirmed save of it, or `reset` (the sheet opens).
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
    reset(): void {
      ids.clear();
    },
  };
}
