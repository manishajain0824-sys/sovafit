import { describe, expect, it, vi } from 'vitest';
import { cardLevels, colors, type ThemeName } from '@caltracker/design-tokens';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { floatingTrayStyle, listCardStyle, inboxRowStyle, nestedBoxStyle, postCardStyle, shareBoxStyle } = await import('./painter-community');

const SCHEMES: ThemeName[] = ['light', 'dark'];

describe('painter-community styles', () => {
  it.each(SCHEMES)('feed post is an L1 card, pinned is tinted with the hero edge (%s)', (s) => {
    const post = postCardStyle(false, s);
    expect(post.backgroundColor).toBe(colors[s].card);
    expect(post.borderColor).toBe(cardLevels[s].edge);
    const pinned = postCardStyle(true, s);
    expect(pinned.backgroundColor).toBe(colors[s].selectedTint);
    expect(pinned.borderColor).toBe(cardLevels[s].heroBorder);
  });

  it.each(SCHEMES)('share box is an L1 row (%s)', (s) => {
    const box = shareBoxStyle(s);
    expect(box.flexDirection).toBe('row');
    expect(box.backgroundColor).toBe(colors[s].card);
  });

  it.each(SCHEMES)('nested box uses the nest fill (%s)', (s) => {
    expect(nestedBoxStyle(s).backgroundColor).toBe(cardLevels[s].nest);
  });

  it.each(SCHEMES)('inbox row grows with text and marks unread (%s)', (s) => {
    const read = inboxRowStyle(false, s);
    const unread = inboxRowStyle(true, s);
    expect(read.height).toBeUndefined();
    expect(read.minHeight).toBe(64);
    expect(read.backgroundColor).toBe(colors[s].card);
    expect(unread.backgroundColor).toBe(colors[s].selectedTint);
    expect(unread.borderColor).toBe(cardLevels[s].heroBorder);
  });

  it.each(SCHEMES)('tray floats on the card fill and list card has no own padding (%s)', (s) => {
    expect(floatingTrayStyle(s).backgroundColor).toBe(colors[s].card);
    expect(floatingTrayStyle(s).borderColor).toBe(cardLevels[s].edge);
    expect(listCardStyle(s).padding).toBe(0);
    expect(listCardStyle(s).backgroundColor).toBe(colors[s].card);
  });
});
