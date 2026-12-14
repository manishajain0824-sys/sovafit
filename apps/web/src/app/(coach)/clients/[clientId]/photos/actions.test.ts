import { beforeEach, describe, expect, it, vi } from 'vitest';

// The coach's photo links: only ids of this workspace's client, at most six, short-lived, paths read from the database.
const rows = vi.fn<() => Promise<{ data: { id: string; photo_path: string }[] | null; error: { code: string } | null }>>();
const eqs: [string, unknown][] = [];
const createSignedUrls = vi.fn<(paths: string[], s: number) => Promise<{ data: { path: string; signedUrl: string }[] | null; error: null }>>();
const query = { select: () => query, eq: (c: string, v: unknown) => (eqs.push([c, v]), query), in: () => rows() };
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws' }) }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () => Promise.resolve({ from: () => query, storage: { from: (b: string) => (b === 'progress-photos' ? { createSignedUrls } : null) } }),
}));

import { progressPhotoLinks } from './actions';

const CLIENT = '00000000-0000-4000-8000-000000000002';
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';

beforeEach(() => {
  rows.mockReset();
  createSignedUrls.mockReset();
  eqs.length = 0;
});

describe('progressPhotoLinks', () => {
  it('refuses bad ids, no ids and more than six before reading anything', async () => {
    for (const ids of [[], ['nope'], [A, 'x'], Array.from({ length: 7 }, () => A)]) {
      expect(await progressPhotoLinks(CLIENT, ids)).toMatchObject({ ok: false, code: 'request_invalid' });
    }
    expect(await progressPhotoLinks('nope', [A])).toMatchObject({ ok: false, code: 'request_invalid' });
    expect(rows).not.toHaveBeenCalled();
  });

  it('signs the paths the database gives, for two minutes, scoped to the coach workspace and client', async () => {
    rows.mockResolvedValue({ data: [{ id: A, photo_path: 'ws/c/a.webp' }, { id: B, photo_path: 'ws/c/b.webp' }], error: null });
    createSignedUrls.mockResolvedValue({ data: [{ path: 'ws/c/b.webp', signedUrl: 'https://s/b' }, { path: 'ws/c/a.webp', signedUrl: 'https://s/a' }], error: null });
    expect(await progressPhotoLinks(CLIENT, [A, B])).toEqual({ ok: true, urls: { [A]: 'https://s/a', [B]: 'https://s/b' } });
    expect(createSignedUrls).toHaveBeenCalledWith(['ws/c/a.webp', 'ws/c/b.webp'], 120);
    expect(eqs).toEqual([['workspace_id', 'ws'], ['client_id', CLIENT]]);
  });

  it('says the photos are gone when RLS shows none (another coach, or deleted), and signs nothing', async () => {
    rows.mockResolvedValue({ data: [], error: null });
    expect(await progressPhotoLinks(CLIENT, [A])).toMatchObject({ ok: false, code: 'progress_photo_gone' });
    expect(createSignedUrls).not.toHaveBeenCalled();
  });

  it('reads a missing table (42P01, PGRST205) as photos gone, not a server error', async () => {
    for (const code of ['42P01', 'PGRST205']) {
      rows.mockResolvedValue({ data: null, error: { code } });
      expect(await progressPhotoLinks(CLIENT, [A])).toMatchObject({ ok: false, code: 'progress_photo_gone' });
    }
    expect(createSignedUrls).not.toHaveBeenCalled();
  });

  it('fails softly on a read error', async () => {
    rows.mockResolvedValue({ data: null, error: { code: 'XX000' } });
    expect(await progressPhotoLinks(CLIENT, [A])).toMatchObject({ ok: false, code: 'progress_photo_open_failed' });
  });
});
