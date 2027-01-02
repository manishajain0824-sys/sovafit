import { assertEquals, assertRejects } from '@std/assert';
import type { SupabaseClient } from '@supabase/supabase-js';
import { listAllObjects, purgeStorage, purgeUntilEmpty, type StorageObject } from './purge-storage.ts';

/** A stand-in for the service-role client: records every remove() call; `fail` makes one bucket fail. */
function fakeAdmin(fail?: string) {
  const calls: { bucket: string; names: string[] }[] = [];
  const admin = {
    storage: {
      from(bucket: string) {
        return {
          remove(names: string[]) {
            calls.push({ bucket, names });
            return Promise.resolve(
              bucket === fail ? { data: null, error: new Error('storage down') } : { data: [], error: null },
            );
          },
        };
      },
    },
  } as unknown as SupabaseClient;
  return { admin, calls };
}

Deno.test('purgeStorage: groups by bucket and removes in chunks of 100', async () => {
  const { admin, calls } = fakeAdmin();
  const objects = [
    ...Array.from({ length: 150 }, (_, i) => ({ bucket_id: 'meal-photos', name: `ws/u/${i}.webp` })),
    { bucket_id: 'avatars', name: 'u/avatar.webp' },
  ];
  assertEquals(await purgeStorage(admin, objects), { removed: 151 });
  assertEquals(
    calls.map((c) => [c.bucket, c.names.length]),
    [['meal-photos', 100], ['meal-photos', 50], ['avatars', 1]],
  );
});

Deno.test('purgeStorage: nothing to remove makes no calls', async () => {
  const { admin, calls } = fakeAdmin();
  assertEquals(await purgeStorage(admin, []), { removed: 0 });
  assertEquals(calls.length, 0);
});

Deno.test('purgeStorage: throws when a bucket fails, so the caller keeps the account for a retry', async () => {
  const { admin } = fakeAdmin('avatars');
  await assertRejects(
    () => purgeStorage(admin, [{ bucket_id: 'avatars', name: 'u/avatar.webp' }]),
    Error,
    'avatars',
  );
});

/** Files in a store that answers at most `cap` rows per list, like the API's row limit. `stuck` names never go. */
function fakeStore(count: number, cap: number, stuck: string[] = []) {
  let files: StorageObject[] = Array.from({ length: count }, (_, i) => ({ bucket_id: 'meal-photos', name: `ws/u/${i}.webp` }));
  const other: StorageObject = { bucket_id: 'meal-photos', name: 'ws/someone-else/1.webp' };
  const removed: string[] = [];
  const admin = {
    storage: {
      from: () => ({
        remove(names: string[]) {
          removed.push(...names);
          files = files.filter((f) => !names.includes(f.name) || stuck.includes(f.name));
          return Promise.resolve({ data: [], error: null });
        },
      }),
    },
  } as unknown as SupabaseClient;
  return {
    admin,
    removed,
    other,
    left: () => files.length,
    list: () => Promise.resolve(files.slice(0, cap)),
    page: (from: number, to: number) => Promise.resolve({ data: files.slice(from, Math.min(to + 1, from + cap)), error: null }),
  };
}

Deno.test('purgeUntilEmpty: removes more files than one list returns, and only listed files', async () => {
  const s = fakeStore(2500, 1000);
  assertEquals(await purgeUntilEmpty(s.admin, s.list), { removed: 2500 });
  assertEquals(s.left(), 0);
  assertEquals(new Set(s.removed).size, 2500);
  assertEquals(s.removed.includes(s.other.name), false);
});

Deno.test('purgeUntilEmpty: stops with an error when a round finds nothing new', async () => {
  const s = fakeStore(150, 100, ['ws/u/7.webp']);
  await assertRejects(() => purgeUntilEmpty(s.admin, s.list), Error, 'still there');
  assertEquals(s.left(), 1, 'everything else is gone');
});

Deno.test('purgeUntilEmpty: a failed list or remove is an error, never "all done"', async () => {
  const s = fakeStore(5, 100);
  await assertRejects(() => purgeUntilEmpty(s.admin, () => Promise.reject(new Error('list down'))), Error, 'list down');
  await assertRejects(() => purgeUntilEmpty(s.admin, s.list, () => Promise.reject(new Error('remove down'))), Error, 'remove down');
  assertEquals(s.left(), 5);
});

Deno.test('listAllObjects: reads every page, whatever the row limit', async () => {
  for (const cap of [300, 1000, 5000]) assertEquals((await listAllObjects(fakeStore(2500, cap).page)).length, 2500, `cap ${cap}`);
  await assertRejects(() => listAllObjects(() => Promise.resolve({ data: null, error: { message: 'list down' } })), Error, 'list down');
});
