import { describe, expect, it } from 'vitest';
import { stickerSrc } from './sticker-src';

describe('stickerSrc', () => {
  it('uses the art when it is in public/stickers', () => {
    expect(stickerSrc('okapi')).toEqual({ src: '/stickers/okapi-sm.webp' });
    expect(stickerSrc('t-rex')).toEqual({ src: '/stickers/t-rex-sm.webp' });
    expect(stickerSrc('sova')).toEqual({ src: '/stickers/sova-sm.webp' }); // sticker set 2
  });
  it('uses a paw for a key with no art (every catalogue sticker has art now)', () => {
    expect(stickerSrc('dodo')).toEqual({ emoji: '🐾' });
  });
});
