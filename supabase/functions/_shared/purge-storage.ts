import type { SupabaseClient } from '@supabase/supabase-js';

export interface StorageObject {
  bucket_id: string;
  name: string;
}

const CHUNK = 100;

/**
 * Removes files through the Storage API (never SQL on storage.objects, which would leave the files behind).
 * Groups by bucket, 100 names per call. Throws on the first error so the caller does not delete the account and a
 * retry can finish the job (removing a file that is already gone is not an error).
 */
export async function purgeStorage(
  admin: SupabaseClient,
  objects: StorageObject[],
): Promise<{ removed: number }> {
  const byBucket = new Map<string, string[]>();
  for (const o of objects) {
    const names = byBucket.get(o.bucket_id) ?? [];
    names.push(o.name);
    byBucket.set(o.bucket_id, names);
  }
  let removed = 0;
  for (const [bucket, names] of byBucket) {
    for (let i = 0; i < names.length; i += CHUNK) {
      const chunk = names.slice(i, i + CHUNK);
      const { error } = await admin.storage.from(bucket).remove(chunk);
      if (error) throw new Error(`Could not remove files from ${bucket}: ${error.message}`);
      removed += chunk.length;
    }
  }
  return { removed };
}

/**
 * Lists, removes, and lists again until nothing is left: one list returns at most the API's row limit (max_rows).
 * Throws when a list or a remove fails, or when a round finds only files an earlier round already removed.
 */
export async function purgeUntilEmpty(
  admin: SupabaseClient,
  list: () => Promise<StorageObject[]>,
  purge: typeof purgeStorage = purgeStorage,
): Promise<{ removed: number }> {
  const seen = new Set<string>();
  for (;;) {
    const objects = await list();
    if (objects.length === 0) return { removed: seen.size };
    const before = seen.size;
    for (const o of objects) seen.add(`${o.bucket_id}/${o.name}`);
    if (seen.size === before) throw new Error(`${objects.length} files are still there after removing them`);
    await purge(admin, objects);
  }
}

/** Every row of a paged list. Moves on by the rows received, so it works whatever the API's row limit is. */
export async function listAllObjects(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<StorageObject[]> {
  const all: StorageObject[] = [];
  for (;;) {
    const { data, error } = await page(all.length, all.length + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as StorageObject[];
    if (rows.length === 0) return all;
    all.push(...rows);
  }
}
