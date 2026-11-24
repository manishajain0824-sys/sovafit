import { describe, expect, it } from 'vitest';
import { newStickersOn, parseNewStickers } from './new-stickers';

describe('newStickersOn', () => {
  it('is on once the minimum build reaches the first build with the new stickers', () => {
    expect(newStickersOn({ ios_min_build: 14, new_stickers_min_build: 14 })).toBe(true);
    expect(newStickersOn({ ios_min_build: 15, new_stickers_min_build: 14 })).toBe(true);
    expect(newStickersOn({ ios_min_build: 13, new_stickers_min_build: 14 })).toBe(false);
  });
  it('is off when switched off or unreadable', () => {
    expect(newStickersOn({ ios_min_build: 14, new_stickers_min_build: null })).toBe(false);
    expect(newStickersOn({ ios_min_build: 14 })).toBe(false);
    expect(newStickersOn(null)).toBe(false);
    expect(newStickersOn('x')).toBe(false);
  });
  it('reads the saved answer', () => {
    expect(parseNewStickers('true')).toBe(true);
    expect(parseNewStickers('false')).toBe(false);
    expect(parseNewStickers(null)).toBe(false);
  });
});
