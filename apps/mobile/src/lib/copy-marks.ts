import type { IsoDate } from '@caltracker/shared';
import { foodCachePrefix } from './device-cache-keys';
import type { KeyValueStorage } from './log-store';

/**
 * "Copy yesterday's lunch" is done once per target day and source meal. The record is kept on the phone (written before
 * the copy is queued), so a history refetch, a restart or a failed refetch can never offer the same copy again. Copies
 * made on another phone are caught by the history match in mealsToCopy.
 */
export type CopyMark = { day: IsoDate; source: string; mealId: string };

const MAX_MARKS = 300;
// Under the food prefix, so Sign out forgets it with the rest of the food data.
export const copyMarksKey = (userId: string, workspaceId: string) => `${foodCachePrefix(userId)}copymarks.${workspaceId}`;
export const markKey = (day: IsoDate, source: string): string => `${day}|${source}`;

export function parseCopyMarks(raw: string | null): CopyMark[] {
  if (raw === null) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((m): m is CopyMark => typeof m === 'object' && m !== null && typeof (m as CopyMark).day === 'string' && typeof (m as CopyMark).source === 'string' && typeof (m as CopyMark).mealId === 'string');
  } catch {
    return [];
  }
}

export type CopyMarks = {
  load(): Promise<CopyMark[]>;
  /** Writes first (rejects when the phone cannot write, leaving nothing marked), then updates the list. */
  add(marks: readonly CopyMark[]): Promise<void>;
  /** Undo: the copies made as these meals are offered again. */
  removeMeals(mealIds: readonly string[]): Promise<void>;
  keys(): ReadonlySet<string>;
};

export function createCopyMarks(storage: KeyValueStorage, key: string, onChange?: (keys: ReadonlySet<string>) => void): CopyMarks {
  let list: CopyMark[] = [];
  let loaded = false;
  let chain: Promise<void> = Promise.resolve();
  const keys = (): ReadonlySet<string> => new Set(list.map((m) => markKey(m.day, m.source)));

  async function ensureLoaded() {
    if (loaded) return;
    list = parseCopyMarks(await storage.getItem(key));
    loaded = true;
  }
  function write(update: (l: CopyMark[]) => CopyMark[]): Promise<void> {
    const p = chain.then(async () => {
      await ensureLoaded();
      const next = update(list).slice(-MAX_MARKS);
      await storage.setItem(key, JSON.stringify(next));
      list = next;
      onChange?.(keys());
    });
    chain = p.catch(() => undefined);
    return p;
  }
  return {
    async load() {
      await chain;
      await ensureLoaded();
      onChange?.(keys());
      return list;
    },
    add: (marks) => write((l) => [...l, ...marks.filter((m) => !l.some((x) => x.day === m.day && x.source === m.source))]),
    removeMeals: (ids) => write((l) => l.filter((m) => !ids.includes(m.mealId))),
    keys,
  };
}
