import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { Database } from '@caltracker/shared';
import { loadOverridePictures, signOverridePictures } from './exercise-override-photos';
import { rowImageSrc } from './exercise-index';

const WS = '00000000-0000-4000-8000-000000000001';
const EX = '00000000-0000-4000-8000-0000000000e1';
const EX2 = '00000000-0000-4000-8000-0000000000e2';
const pic = (ex: string, id: string) => ({ path: `${WS}/${ex}/${id}.webp`, thumbPath: `${WS}/${ex}/${id}-thumb.webp` });
const A = pic(EX, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const B = pic(EX2, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

function fake(rows: unknown[], missing: string[] = []) {
  const calls = { filters: [] as string[], signed: [] as string[][] };
  const q = {
    select: () => q,
    eq: (c: string, v: string) => (calls.filters.push(`${c}=${v}`), q),
    not: (c: string) => (calls.filters.push(`${c} not null`), q),
    in: (c: string, v: string[]) => (calls.filters.push(`${c} in ${v.join(',')}`), q),
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok),
  };
  const client = {
    from: () => q,
    storage: {
      from: () => ({
        createSignedUrls: (paths: string[]) => {
          calls.signed.push(paths);
          return Promise.resolve({
            data: paths.map((p) => (missing.includes(p) ? { path: p, signedUrl: '', error: 'Object not found' } : { path: p, signedUrl: `https://s/${p}?t`, error: null })),
            error: null,
          });
        },
      }),
    },
  } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const row = (ex: string, p: { path: string; thumbPath: string }) => ({ exercise_id: ex, start_photo_path: p.path, start_thumb_path: p.thumbPath, end_photo_path: null, end_thumb_path: null });

describe('loadOverridePictures', () => {
  it('reads only this workspace, signs every file in one request', async () => {
    const { client, calls } = fake([row(EX, A), row(EX2, B)]);
    const out = await loadOverridePictures(client, WS);
    expect(calls.filters).toEqual([`workspace_id=${WS}`, 'start_photo_path not null']);
    expect(calls.signed).toEqual([[A.path, A.thumbPath, B.path, B.thumbPath]]);
    expect(out.get(EX)).toEqual([{ ...A, url: `https://s/${A.path}?t`, thumbUrl: `https://s/${A.thumbPath}?t` }]);
  });

  it('can ask for some exercises only, and skips the query for none', async () => {
    const { client, calls } = fake([]);
    await loadOverridePictures(client, WS, [EX]);
    expect(calls.filters).toContain(`exercise_id in ${EX}`);
    const none = fake([]);
    expect((await loadOverridePictures(none.client, WS, [])).size).toBe(0);
    expect(none.calls.filters).toEqual([]);
  });

  it('never fails: a bad workspace id or a broken client means the illustrations', async () => {
    const { client } = fake([row(EX, A)]);
    expect((await loadOverridePictures(client, 'nope')).size).toBe(0);
    const broken = { from: () => ({ select: () => Promise.resolve({ data: [], error: null }) }) } as unknown as SupabaseClient<Database>;
    expect((await loadOverridePictures(broken, WS)).size).toBe(0);
  });
});

describe('signOverridePictures', () => {
  it('leaves out a picture whose file is gone (falls back to the illustration)', async () => {
    const { client } = fake([], [A.thumbPath]);
    const out = await signOverridePictures(client, [row(EX, A), row(EX2, B)]);
    expect(out.has(EX)).toBe(false);
    expect(out.get(EX2)?.[0]?.thumbUrl).toBe(`https://s/${B.thumbPath}?t`);
  });
});

describe('rowImageSrc', () => {
  it('prefers the coach thumbnail, then the illustration, then none', () => {
    const url = (p: string) => `pub/${p}`;
    expect(rowImageSrc({ imagePath: 'caltracker/x.webp', thumbUrl: 'https://s/t' }, url)).toBe('https://s/t');
    expect(rowImageSrc({ imagePath: 'caltracker/x.webp' }, url)).toBe('pub/caltracker/x.webp');
    expect(rowImageSrc({ imagePath: null, thumbUrl: null }, url)).toBeNull();
  });
});
