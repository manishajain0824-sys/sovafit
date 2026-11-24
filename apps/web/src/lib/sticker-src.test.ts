import { describe, expect, it } from 'vitest';
import { stickerSrc } from './sticker-src';

describe('stickerSrc', () => {
  it('uses the art when it is in public/stickers', () => {
    expect(stickerSrc('okapi')).toEqual({ src: '/stickers/okapi-sm.webp' });
    expect(stickerSrc('t-rex')).toEqual({ src: '/stickers/t-rex-sm.webp' });
  });
  it('uses the emoji for a sticker whose art is not made yet, and a paw for an unknown key', () => {
    expect(stickerSrc('mermaid')).toEqual({ emoji: '🧜' });
    expect(stickerSrc('argentinosaurus')).toEqual({ emoji: '🦕' });
    expect(stickerSrc('dodo')).toEqual({ emoji: '🐾' });
  });
});
