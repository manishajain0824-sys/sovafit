import { beforeEach, describe, expect, it } from 'vitest';
import { MEDIA_TTL_MS, cachedMedia, clearRecipeMediaCache, rememberMedia } from './recipe-media-cache';

const m = { photoUrl: 'https://x/p.webp', minutes: 15, recipeId: 'r1' };

describe('recipe media cache', () => {
  beforeEach(clearRecipeMediaCache);
  it('returns what was remembered until it is 30 minutes old', () => {
    rememberMedia('u1', 'rv1', m, 1000);
    expect(cachedMedia('u1', 'rv1', 1000 + MEDIA_TTL_MS - 1)).toEqual(m);
    expect(cachedMedia('u1', 'rv1', 1000 + MEDIA_TTL_MS)).toBeNull();
  });
  it('never hands one user the links of another', () => {
    rememberMedia('u1', 'rv1', m, 1000);
    expect(cachedMedia('u2', 'rv1', 1001)).toBeNull();
  });
  it('is empty after sign-out', () => {
    rememberMedia('u1', 'rv1', m, 1000);
    clearRecipeMediaCache();
    expect(cachedMedia('u1', 'rv1', 1001)).toBeNull();
  });
});
