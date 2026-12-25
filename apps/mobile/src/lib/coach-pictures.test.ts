import { describe, expect, it, vi } from 'vitest';
import { coachPicturesKey, createCoachPictures, parseStoredPaths, type CoachPictureRow, type CoachPictureUrls } from './coach-pictures';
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
      { url: 'https://signed/w/e1/a.webp?t=1', thumbUrl: 'https://signed/w/e1/a-thumb.webp?t=1', path: 'w/e1/a.webp', thumbPath: 'w/e1/a-thumb.webp' },
      { url: 'https://signed/w/e1/b.webp?t=1', thumbUrl: 'https://signed/w/e1/b-thumb.webp?t=1', path: 'w/e1/b.webp', thumbPath: 'w/e1/b-thumb.webp' },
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

  it('keeps a removed picture removed when another exercise loads, in memory and after a restart', async () => {
    const storage = memoryStorage();
    await make({ storage, fetchRows: () => Promise.resolve([row('A')]) }).c.load(['A']); // saved: A has a picture
    await new Promise((r) => setTimeout(r, 0));
    // The coach removes A's picture; a new session loads A (server: none), then B.
    const rows = [row('B')];
    const fetchRows = (ids: readonly string[] | null) => Promise.resolve(rows.filter((r) => !ids || ids.includes(r.exercise_id)));
    const s2 = make({ storage, fetchRows }).c;
    expect(await s2.load(['A'])).toEqual({});
    const withB = await s2.load(['B']);
    expect(withB.A).toBeUndefined();
    expect(withB.B).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(parseStoredPaths(storage.map.get(coachPicturesKey('u1', 'w1')) ?? null).A).toBeUndefined(); // saved copy too
    const restarted = make({ storage, fetchRows: () => Promise.reject(new Error('offline')) }).c;
    const out = await restarted.load(['A', 'B']);
    expect(out.A).toBeUndefined();
    expect(out.B).toHaveLength(1);
  });

  it('keeps the last answer when a later load fails', async () => {
    let broken = false;
    const t = { now: 0 };
    const { c } = make({
      fetchRows: () => (broken ? Promise.reject(new Error('x')) : Promise.resolve([row('e1')])),
      signPaths: (ps) => (broken ? Promise.reject(new Error('x')) : Promise.resolve(new Map(ps.map((p) => [p, `u/${p}`] as const)))),
    }, t);
    const good = await c.load(['e1']);
    broken = true;
    t.now = 55 * 60 * 1000; // links nearly out of date, and signing fails
    expect(await c.load(['e1'])).toEqual(good);
  });

  it('signs only thumbnails when asked, for the picker', async () => {
    const { c, signPaths } = make();
    const out = await c.load(null, { thumbsOnly: true });
    expect(signPaths.mock.calls[0][0]).toEqual(['w/e1/a-thumb.webp', 'w/e1/b-thumb.webp']);
    expect(out.e1[0].thumbUrl).toContain('a-thumb');
  });

  it('gives each picture a stable key that does not change when only the link is renewed', async () => {
    const t = { now: 0 };
    const { c } = make({}, t);
    const a = (await c.load(['e1'])).e1[0] as CoachPictureUrls;
    t.now = 55 * 60 * 1000;
    const b = (await c.load(['e1'])).e1[0] as CoachPictureUrls;
    expect(b.url).toBe(a.url); // same fake token in this test...
    expect(a.path).toBe('w/e1/a.webp');
    expect(a.thumbPath).toBe('w/e1/a-thumb.webp');
  });

  it('says when the links need renewing', async () => {
    const t = { now: 0 };
    const { c } = make({}, t);
    expect(c.renewInMs(['e1'])).toBeNull();
    await c.load(['e1']);
    expect(c.renewInMs(['e1'])).toBe(50 * 60 * 1000);
    t.now = 51 * 60 * 1000;
    expect(c.renewInMs(['e1'])).toBe(0);
  });

  it('thumbnail-only results carry no full-size url or path (they must never be filed under the full picture)', async () => {
    const { c } = make();
    const out = await c.load(null, { thumbsOnly: true });
    expect(out.e1[0]).toEqual({ thumbUrl: 'https://signed/w/e1/a-thumb.webp?t=1', thumbPath: 'w/e1/a-thumb.webp' });
    expect(c.peek(null, true).e1[0]).toEqual(out.e1[0]);
  });

  it('peek and renewInMs for thumbnails ignore full-size links', async () => {
    const t = { now: 0 };
    const { c } = make({}, t);
    await c.load(['e1']); // full + thumbs signed at 0
    t.now = 55 * 60 * 1000; // all within the margin
    const thumbs = make({}, t).c;
    await thumbs.load(null, { thumbsOnly: true });
    expect(thumbs.renewInMs(null, true)).toBe(50 * 60 * 1000); // only thumbs count; the full-size ones were never signed here
    expect(thumbs.peek(null).e1).toBeUndefined(); // no full links signed, so no full pictures
  });

  it('reports success only when the read and the signing worked', async () => {
    expect((await make().c.loadWithStatus(['e1'])).ok).toBe(true);
    expect((await make({ fetchRows: () => Promise.resolve([]) }).c.loadWithStatus(['e1'])).ok).toBe(true); // nothing to show is fine
    expect((await make({ fetchRows: () => Promise.reject(new Error('x')) }).c.loadWithStatus(['e1'])).ok).toBe(false);
    expect((await make({ signPaths: () => Promise.reject(new Error('x')) }).c.loadWithStatus(['e1'])).ok).toBe(false);
    expect((await make({ signPaths: () => Promise.resolve(new Map()) }).c.loadWithStatus(['e1'])).ok).toBe(false);
  });

  it('returns nothing for an exercise when one of its two pictures cannot be signed (the end picture must not pose as the start)', async () => {
    const noStart = (ps: string[]) => Promise.resolve(new Map(ps.filter((p) => !p.includes('/a')).map((p) => [p, `u/${p}`] as const)));
    expect(await make({ signPaths: noStart }).c.load(['e1'])).toEqual({});
    expect(await make({ signPaths: noStart }).c.load(['e1'], { thumbsOnly: true })).toEqual({});
  });

  it('does not save paths when another account is signed in by the time the write happens', async () => {
    let me = 'u1';
    const storage = memoryStorage();
    const { c } = make({ storage, isSignedInAs: (id: string) => id === me });
    const loading = c.load(['e1']);
    me = 'u2'; // signed out / switched while the answer was on its way
    await loading;
    await new Promise((r) => setTimeout(r, 0));
    expect(storage.map.get(coachPicturesKey('u1', 'w1'))).toBeUndefined();
  });

  it('a replaced picture shows under its new path (so a new image cache key)', async () => {
    let rows = [row('e1')];
    const { c } = make({ fetchRows: () => Promise.resolve(rows) });
    expect(((await c.load(['e1'])).e1[0] as CoachPictureUrls).path).toBe('w/e1/a.webp');
    rows = [{ ...row('e1'), start_photo_path: 'w/e1/z.webp', start_thumb_path: 'w/e1/z-thumb.webp' }];
    expect(((await c.load(['e1'])).e1[0] as CoachPictureUrls).path).toBe('w/e1/z.webp');
  });
});
