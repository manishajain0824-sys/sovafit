import { describe, expect, it } from 'vitest';
import {
  RECIPE_PHOTO_MAX_BYTES,
  RECIPE_PHOTO_STEPS,
  RecipePhotoTooBigError,
  fitPhotoUnder,
} from '../../src/nutrition/recipe-photo';

describe('recipe photo size fitting', () => {
  it('keeps the target under the 200 KB bucket cap', () => {
    expect(RECIPE_PHOTO_MAX_BYTES).toBeLessThanOrEqual(190 * 1024);
  });

  it('steps only ever get smaller', () => {
    for (let i = 1; i < RECIPE_PHOTO_STEPS.length; i++) {
      const a = RECIPE_PHOTO_STEPS[i - 1]!;
      const b = RECIPE_PHOTO_STEPS[i]!;
      expect(
        b.maxEdge <= a.maxEdge &&
          b.quality <= a.quality &&
          (b.maxEdge < a.maxEdge || b.quality < a.quality),
      ).toBe(true);
    }
  });

  it('uses the first attempt when it already fits', async () => {
    const calls: number[] = [];
    const out = await fitPhotoUnder(
      (s) => {
        calls.push(s.maxEdge);
        return Promise.resolve({ bytes: 100 * 1024, s });
      },
      (r) => r.bytes,
    );
    expect(calls).toHaveLength(1);
    expect(out.s).toEqual(RECIPE_PHOTO_STEPS[0]);
  });

  it('retries smaller until it fits, returning the first that does', async () => {
    const out = await fitPhotoUnder(
      (s) => Promise.resolve({ bytes: s.maxEdge * 200, s }),
      (r) => r.bytes,
    );
    expect(out.bytes).toBeLessThanOrEqual(RECIPE_PHOTO_MAX_BYTES);
    expect(out.s).not.toEqual(RECIPE_PHOTO_STEPS[0]);
  });

  it('accepts a file of exactly the limit', async () => {
    const out = await fitPhotoUnder(
      () => Promise.resolve({ bytes: RECIPE_PHOTO_MAX_BYTES }),
      (r) => r.bytes,
    );
    expect(out.bytes).toBe(RECIPE_PHOTO_MAX_BYTES);
  });

  it('throws when even the smallest attempt is too big', async () => {
    await expect(
      fitPhotoUnder(
        () => Promise.resolve({ bytes: 10_000_000 }),
        (r) => r.bytes,
      ),
    ).rejects.toBeInstanceOf(RecipePhotoTooBigError);
  });

  it('treats an unreadable size (0) as not fitting', async () => {
    await expect(
      fitPhotoUnder(
        () => Promise.resolve({ bytes: 0 }),
        (r) => r.bytes,
      ),
    ).rejects.toBeInstanceOf(RecipePhotoTooBigError);
  });
});
