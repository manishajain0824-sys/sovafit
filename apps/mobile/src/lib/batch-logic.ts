// Pure helpers for the batched reads that replaced one-request-per-item loops (incident 15 Dec 2026).

/** The first candidate (they are oldest first) whose award exists, from one batched read of the awards; else null. */
export function firstWithAward(candidates: readonly string[], awarded: ReadonlySet<string>): string | null {
  return candidates.find((id) => awarded.has(id)) ?? null;
}

/** The newest message of each group from one batched read (rows of many groups, any order). */
export function latestMessageByGroup<R extends { group_id: string; created_at: string }>(rows: readonly R[]): Map<string, R> {
  const out = new Map<string, R>();
  for (const r of rows) {
    const cur = out.get(r.group_id);
    if (!cur || Date.parse(r.created_at) > Date.parse(cur.created_at)) out.set(r.group_id, r);
  }
  return out;
}

/**
 * Reads every row of an ordered query in pages of `size`: `page(from, to)` returns that range, or null when the read
 * failed. A server gives only so many rows at once (1,000 here), so one unpaged read of a long list is cut off without
 * a word. Stops at the first page that is not full. Null when a page fails or after `maxPages` (never half a result).
 */
export async function readAllPages<T>(page: (from: number, to: number) => Promise<T[] | null>, size: number, maxPages = 200): Promise<T[] | null> {
  const out: T[] = [];
  for (let n = 0; n < maxPages; n++) {
    const rows = await page(n * size, n * size + size - 1);
    if (!rows) return null;
    out.push(...rows);
    if (rows.length < size) return out;
  }
  return null;
}

/** Splits ids into chunks so one `.in()` list never makes the request URL too long. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Collects the ids asked for within one tick and answers them with a single read (the Done cards on Today each wanted
 * their own award). `read` gets the distinct ids and returns the value per id; ids it leaves out resolve to null.
 */
export function createBatcher<V>(read: (ids: string[]) => Promise<Map<string, V>>, delayMs = 0) {
  let pending: Map<string, Array<{ resolve: (v: V | null) => void; reject: (e: unknown) => void }>> | null = null;
  const flush = () => {
    const batch = pending!;
    pending = null;
    read([...batch.keys()]).then(
      (res) => batch.forEach((waiters, id) => waiters.forEach((w) => w.resolve(res.get(id) ?? null))),
      (e: unknown) => batch.forEach((waiters) => waiters.forEach((w) => w.reject(e))),
    );
  };
  return {
    get(id: string): Promise<V | null> {
      return new Promise((resolve, reject) => {
        if (!pending) {
          pending = new Map();
          setTimeout(flush, delayMs);
        }
        const list = pending.get(id) ?? [];
        list.push({ resolve, reject });
        pending.set(id, list);
      });
    },
  };
}
