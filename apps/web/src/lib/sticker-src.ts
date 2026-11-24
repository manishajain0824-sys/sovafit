import { STICKERS } from '@caltracker/shared';
import { STICKER_ART } from './sticker-art';

/**
 * How the coach site draws a sticker: its small WebP from public/stickers, or, for one whose art isn't made yet (the
 * dinosaurs and Legends, 2026-11-24), its emoji (a paw when it has none).
 */
export function stickerSrc(key: string): { src: string } | { emoji: string } {
  if (STICKER_ART.has(key)) return { src: `/stickers/${key}-sm.webp` };
  return { emoji: STICKERS.find((s) => s.key === key)?.emoji ?? '🐾' };
}
