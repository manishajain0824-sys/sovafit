import { describe, expect, it, vi } from 'vitest';
import { coachPicturesKey, createCoachPictures, parseStoredPaths, type CoachPictureRow } from './coach-pictures';
import { memoryStorage } from './log-fixtures';

const row = (id: string, n = 1): CoachPictureRow => ({
  exercise_id: id,
  start_photo_path: `w/${id}/a.webp`,
  start_thumb_path: `w/${id}/a-thumb.webp`,
  end_photo_path: n > 1 ? `w/${id}/b.webp` : null,
  end_thumb_path: n > 1 ? `w/${id}/b-thumb.webp` : null,
});
const signer = () => vi.fn((paths: string[]) => Promise.resolve(new Map(paths.map((p) => [p, `https://signed/${p}?t=1`] as const))));

function make(over: Partial<Parameters<typeof createCoachPictures>[0]> = {}, t = { now: 0 }) {
  const storage = memoryStorage();
  const fetchRows = vi.fn((ids: readonly string[] | null) => Promise.resolve(ids === undefined ? [] : [row('e1', 2)]));
  const signPaths = signer();
  const c = createCoachPictures({ storage, userId: 'u1', workspaceId: 'w1', fetchRows, signPaths, now: () => t.now, ...over });
  return { c, storage, fetchRows, signPaths, t };
}

describe('createCoachPictures', () => {
  it('returns signed full and thumb links per exercise, in order, signing everything in one request', async () => {
    const { c, signPaths } = make();
    const out = await c.load(['e1']);
    expect(out.e1).toEqual([
      { url: 'https://signed/w/e1/a.webp?t=1', thumbUrl: 'https://signed/w/e1/a-thumb.webp?t=1' },
      { url: 'https://signed/w/e1/b.webp?t=1', thumbUrl: 'https://signed/w/e1/b-thumb.webp?t=1' },
    ]);
    expect(signPaths).toHaveBeenCalledTimes(1);
  });

  it('leaves out exercises with no pictures', async () => {
    const { c } = make({ fetchRows: () => Promise.resolve([]) });
    expect(await c.load(['e1'])).toEqual({});
  });

  it('does not sign again on a second load, but signs again once the links are nearly out of date', async () => {
    const { c, signPaths, t } = make();
    await c.load(['e1']);
    await c.load(['e1']);
    expect(signPaths).toHaveBeenCalledTimes(1);
    t.now = 55 * 60 * 1000;
    await c.load(['e1']);
    expect(signPaths).toHaveBeenCalledTimes(2);
  });

  it('saves paths only, never links', async () => {
    const { c, storage } = make();
    await c.load(['e1']);
    await new Promise((r) => setTimeout(r, 0));
    const raw = storage.map.get(coachPicturesKey('u1', 'w1'))!;
    expect(raw).not.toContain('signed');
    expect(raw).not.toContain('http');
    expect(parseStoredPaths(raw).e1).toHaveLength(2);
  });

  it('uses the saved paths, re-signed, when the server read fails', async () => {
    const storage = memoryStorage();
    await make({ storage }).c.load(['e1']);
    await new Promise((r) => setTimeout(r, 0));
    const { c, signPaths } = make({ storage, fetchRows: () => Promise.reject(new Error('offline')) });
    const out = await c.load(['e1']);
    expect(out.e1).toHaveLength(2);
    expect(signPaths).toHaveBeenCalledTimes(1);
  });

  it('shows no coach pictures when the read fails and nothing is saved, or when signing fails', async () => {
    expect(await make({ fetchRows: () => Promise.reject(new Error('x')) }).c.load(['e1'])).toEqual({});
    expect(await make({ signPaths: () => Promise.reject(new Error('x')) }).c.load(['e1'])).toEqual({});
    expect(await make({ signPaths: () => Promise.resolve(new Map()) }).c.load(['e1'])).toEqual({});
  });

  it('skips a picture whose thumb could not be signed', async () => {
    const { c } = make({ signPaths: (ps) => Promise.resolve(new Map(ps.filter((p) => !p.includes('thumb')).map((p) => [p, `u/${p}`] as const))) });
    expect(await c.load(['e1'])).toEqual({});
  });

  it('drops a picture the coach removed on the next read, and so from the saved copy', async () => {
    let rows = [row('e1', 2)];
    const { c, storage } = make({ fetchRows: () => Promise.resolve(rows) });
    await c.load(['e1']);
    rows = [];
    expect(await c.load(['e1'])).toEqual({});
    await new Promise((r) => setTimeout(r, 0));
    expect(parseStoredPaths(storage.map.get(coachPicturesKey('u1', 'w1')) ?? null)).toEqual({});
  });

  it('keeps users and workspaces apart in storage', () => {
    expect(coachPicturesKey('u1', 'w1')).not.toBe(coachPicturesKey('u2', 'w1'));
    expect(coachPicturesKey('u1', 'w1')).not.toBe(coachPicturesKey('u1', 'w2'));
  });

  it('peek answers from memory only, and null loads every exercise of the workspace', async () => {
    const fetchRows = vi.fn((ids: readonly string[] | null) => Promise.resolve(ids === undefined ? [] : [row('e1'), row('e2')]));
    const { c } = make({ fetchRows });
    expect(c.peek(['e1'])).toEqual({});
    const all = await c.load(null);
    expect(Object.keys(all).sort()).toEqual(['e1', 'e2']);
    expect(fetchRows).toHaveBeenCalledWith(null);
    expect(c.peek(['e2']).e2).toHaveLength(1);
  });

  it('parseStoredPaths ignores junk', () => {
    expect(parseStoredPaths('nope')).toEqual({});
    expect(parseStoredPaths(JSON.stringify({ e1: [{ path: 1 }], e2: [{ path: 'a', thumbPath: 'b' }] }))).toEqual({ e2: [{ path: 'a', thumbPath: 'b' }] });
  });
});
