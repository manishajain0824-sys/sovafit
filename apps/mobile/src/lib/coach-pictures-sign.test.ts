import { beforeEach, describe, expect, it, vi } from 'vitest';

// Signing the coach's pictures (private bucket): every path asked for at once goes in one request, links are reused
// while good, a failed one is left out (the illustration shows), and a different user starts with none.

const calls: string[][] = [];
let fail = new Set<string>();

vi.mock('react-native', () => ({ Image: { prefetch: () => Promise.resolve(true) } }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: () => Promise.resolve(null), setItem: () => Promise.resolve(), removeItem: () => Promise.resolve() } }));
vi.mock('./supabase', () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        getPublicUrl: (p: string) => ({ data: { publicUrl: `pub/${p}` } }),
        createSignedUrls: (paths: string[]) => {
          calls.push(paths);
          return Promise.resolve({
            data: paths.map((p) => (fail.has(p) ? { path: p, signedUrl: '', error: 'Object not found' } : { path: p, signedUrl: `https://s/${bucket}/${p}?token=x`, error: null })),
            error: null,
          });
        },
      }),
    },
  },
}));

const { exerciseDetailsFor, forgetCoachPictureLinks, knownCoachPictureUrls, signCoachPictures } = await import('./exercise-detail-api');

beforeEach(() => {
  calls.length = 0;
  fail = new Set();
  forgetCoachPictureLinks();
});

describe('signCoachPictures', () => {
  it('signs paths asked for in the same moment in one request, from the private bucket', async () => {
    const [a, b] = await Promise.all([signCoachPictures(['w/e/a-thumb.webp']), signCoachPictures(['w/e/b-thumb.webp'])]);
    expect(calls).toEqual([['w/e/a-thumb.webp', 'w/e/b-thumb.webp']]);
    expect(a).toEqual({ 'w/e/a-thumb.webp': 'https://s/exercise-override-photos/w/e/a-thumb.webp?token=x' });
    expect(b['w/e/b-thumb.webp']).toContain('exercise-override-photos');
  });

  it('reuses a good link without asking again', async () => {
    await signCoachPictures(['w/e/a.webp']);
    await signCoachPictures(['w/e/a.webp']);
    expect(calls).toHaveLength(1);
    expect(knownCoachPictureUrls(['w/e/a.webp'])['w/e/a.webp']).toBeDefined();
  });

  it('leaves out a path that could not be signed', async () => {
    fail = new Set(['w/e/gone.webp']);
    expect(await signCoachPictures(['w/e/gone.webp', 'w/e/ok.webp'])).toEqual({ 'w/e/ok.webp': 'https://s/exercise-override-photos/w/e/ok.webp?token=x' });
  });

  it('a different signed-in user starts with no links', async () => {
    exerciseDetailsFor('u1');
    await signCoachPictures(['w/e/a.webp']);
    exerciseDetailsFor('u2');
    expect(knownCoachPictureUrls(['w/e/a.webp'])).toEqual({});
  });
});
