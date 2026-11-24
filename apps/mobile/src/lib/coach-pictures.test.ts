import { describe, expect, it } from 'vitest';
import { createDetailCache, detailKey, shownPictures, thumbSource, type ExerciseDetail } from './exercise-detail';
import { memoryStorage } from './log-fixtures';

// Board EX2: the coach's own pictures of a built-in replace our illustrations in the client app (exercise sheet and
// thumbnails), through signed links. Offline or a missing file falls back to the illustrations.

const start = { path: 'ws/ex/a.webp', thumbPath: 'ws/ex/a-thumb.webp' };
const end = { path: 'ws/ex/b.jpg', thumbPath: 'ws/ex/b-thumb.jpg' };
const base: ExerciseDetail = {
  id: 'e1',
  name: 'Kettlebell Sumo Squat',
  imagePaths: ['caltracker/sumo/0.webp', 'caltracker/sumo/1.webp'],
  primaryMuscles: ['glutes'],
  secondaryMuscles: [],
  equipment: 'kettlebell',
  instructions: [],
  videoUrl: null,
};
const withCoach: ExerciseDetail = { ...base, coachPictures: [start, end] };
const signedAll = { [start.path]: 'S', [start.thumbPath]: 'St', [end.path]: 'E', [end.thumbPath]: 'Et' };
const pub = (p: string) => `pub/${p}`;

describe('shownPictures', () => {
  it('shows the coach pictures, start then end, when their links are signed', () => {
    expect(shownPictures(withCoach, signedAll)).toEqual({ kind: 'coach', pictures: [{ url: 'S', thumbUrl: 'St' }, { url: 'E', thumbUrl: 'Et' }] });
  });
  it('one picture only: one, no switch needed', () => {
    expect(shownPictures({ ...base, coachPictures: [start] }, signedAll)).toEqual({ kind: 'coach', pictures: [{ url: 'S', thumbUrl: 'St' }] });
  });
  it('falls back to our illustrations when no link could be signed (offline, file gone)', () => {
    expect(shownPictures(withCoach, {})).toEqual({ kind: 'default', paths: base.imagePaths });
  });
  it('skips a picture with a missing link', () => {
    expect(shownPictures(withCoach, { [end.path]: 'E', [end.thumbPath]: 'Et' })).toEqual({ kind: 'coach', pictures: [{ url: 'E', thumbUrl: 'Et' }] });
  });
  it('no coach pictures: ours', () => {
    expect(shownPictures(base, signedAll)).toEqual({ kind: 'default', paths: base.imagePaths });
    expect(shownPictures(undefined, {})).toEqual({ kind: 'default', paths: [] });
  });
});

describe('thumbSource', () => {
  it('prefers the coach thumbnail, then our first illustration', () => {
    expect(thumbSource(withCoach, signedAll, pub)).toBe('St');
    expect(thumbSource(withCoach, {}, pub)).toBe('pub/caltracker/sumo/0.webp');
    expect(thumbSource({ ...base, imagePaths: [] }, {}, pub)).toBeUndefined();
  });
});

describe('detail cache and coach pictures', () => {
  it('keeps the coach picture paths (never signed links) on the phone', async () => {
    const storage = memoryStorage();
    const cache = createDetailCache(storage, () => Promise.resolve([withCoach]), 'u1');
    expect((await cache.load(['e1'])).e1?.coachPictures).toEqual([start, end]);
    const stored = storage.map.get(detailKey('u1', 'e1')) ?? '';
    expect(stored).toContain(start.path);
    expect(stored).not.toContain('token=');
  });

  it('reads an older stored copy without coach pictures, and drops malformed ones', async () => {
    const storage = memoryStorage();
    storage.map.set(detailKey('u1', 'e1'), JSON.stringify({ savedAt: 1, detail: base }));
    storage.map.set(detailKey('u1', 'e2'), JSON.stringify({ savedAt: 1, detail: { ...base, id: 'e2', coachPictures: [{ path: 1 }, start, end, start] } }));
    const offline = createDetailCache(storage, () => Promise.reject(new Error('offline')), 'u1');
    const found = await offline.load(['e1', 'e2']);
    expect(found.e1).toEqual(base);
    expect(found.e1?.coachPictures).toBeUndefined();
    expect(found.e2?.coachPictures).toEqual([start, end]);
  });

  it('a fetched detail with no coach pictures has none', async () => {
    const cache = createDetailCache(memoryStorage(), () => Promise.resolve([{ ...base, coachPictures: [] }]), 'u1');
    expect((await cache.load(['e1'])).e1).toEqual(base);
  });
});
