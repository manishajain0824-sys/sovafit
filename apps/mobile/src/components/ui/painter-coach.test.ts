import { describe, expect, it, vi } from 'vitest';
import { cardLevels, colors, contrastRatio, mixHex, shadow } from '@caltracker/design-tokens';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { bigButtonStyle, bubbleFill, bubbleStyle, chatAvatarStyle, chatGlow, sendButtonStyle, switchStyle, chatRowStyle, filterPillStyle } = await import('./painter-coach');

describe.each(['light', 'dark'] as const)('coach inbox styles in %s', (t) => {
  const c = colors[t];
  it('big buttons: filled primary, or card with a primary border; labels and count pills stay readable', () => {
    const p = bigButtonStyle('primary', t);
    expect(p.face).toMatchObject({ backgroundColor: c.primary, boxShadow: shadow.md[t] });
    expect(contrastRatio(p.label.color as string, c.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.pillText.color as string, p.pill.backgroundColor as string)).toBeGreaterThanOrEqual(4.5);
    const s = bigButtonStyle('secondary', t);
    expect(s.face).toMatchObject({ backgroundColor: c.card, borderColor: c.primary });
    expect(contrastRatio(s.label.color as string, c.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(s.pillText.color as string, s.pill.backgroundColor as string)).toBeGreaterThanOrEqual(4.5);
  });
  it('bubbles: theirs on the card with the edge hairline; mine 24% primary in the card with the selected edge', () => {
    expect(bubbleStyle(false, t, false)).toMatchObject({ backgroundColor: c.card, borderColor: cardLevels[t].edge, borderWidth: 1, borderRadius: 16, boxShadow: shadow.sm[t] });
    expect(bubbleStyle(true, t, false)).toMatchObject({ backgroundColor: mixHex(c.card, c.primary, t === 'light' ? 0.38 : 0.34), borderColor: c.selectedEdge, borderWidth: 1, borderRadius: 16 });
    expect(bubbleFill(true, t)).toBe(bubbleStyle(true, t, false).backgroundColor);
    for (const fg of [c.text, c.text2]) expect(contrastRatio(fg, bubbleFill(true, t))).toBeGreaterThanOrEqual(4.5);
  });
  it('bubbles: a small corner on the sender\'s side of the last one only', () => {
    expect(bubbleStyle(false, t, true)).toMatchObject({ borderBottomLeftRadius: 0 });
    expect(bubbleStyle(true, t, true)).toMatchObject({ borderBottomRightRadius: 0 });
    expect(bubbleStyle(false, t, false).borderBottomLeftRadius).toBeUndefined();
  });
  it('initials circle and page glows use the hero edge and glow', () => {
    expect(chatAvatarStyle(t)).toMatchObject({ backgroundColor: c.card, borderColor: cardLevels[t].heroBorder, borderWidth: 1.5 });
    expect(chatGlow(t)).toEqual({ color: c.primary, opacity: t === 'light' ? 0.16 : 0.22 });
  });
  it('chats list: rows are cards with the edge hairline; filter pills and row text stay readable', () => {
    expect(chatRowStyle(t)).toMatchObject({ backgroundColor: c.card, borderColor: cardLevels[t].edge, borderWidth: 1, boxShadow: shadow.sm[t] });
    for (const fg of [c.text, c.text2, c.accentText]) expect(contrastRatio(fg, c.card)).toBeGreaterThanOrEqual(4.5);
    const off = filterPillStyle(false, t);
    expect(off.face.backgroundColor).toBe(c.card);
    expect(contrastRatio(off.label.color as string, c.card)).toBeGreaterThanOrEqual(4.5);
    expect(filterPillStyle(true, t).face).toMatchObject({ backgroundColor: c.selectedTint, borderColor: c.selectedEdge });
  });
  it('send: primary when ready, flat fill with a readable muted label when off', () => {
    expect(sendButtonStyle(true, t).box.backgroundColor).toBe(c.primary);
    const off = sendButtonStyle(false, t);
    expect(off.box.backgroundColor).toBe(c.fill);
    expect(off.box.boxShadow).toBeUndefined();
    expect(contrastRatio(off.text.color as string, c.fill)).toBeGreaterThanOrEqual(4.5);
  });
  it('switch: on is primary; the knob is 3:1 on its track either way', () => {
    for (const on of [true, false]) {
      const s = switchStyle(on, t);
      expect(contrastRatio(s.knob.backgroundColor as string, s.track.backgroundColor as string)).toBeGreaterThanOrEqual(3);
    }
    expect(switchStyle(true, t).track.backgroundColor).toBe(c.primary);
  });
});

describe.each(['light', 'dark'] as const)('reaction pill in %s (chat actions, picture react-1)', (t) => {
  const c = colors[t];
  it('plain: on the card with the 1.5 px card edge; mine: the selected tint with a 2 px selected edge', async () => {
    const { reactionPillStyle } = await import('./painter-coach');
    expect(reactionPillStyle(false, t).face).toMatchObject({ backgroundColor: c.card, borderWidth: 1.5, borderColor: cardLevels[t].edge, boxShadow: shadow.sm[t] });
    expect(reactionPillStyle(true, t).face).toMatchObject({ backgroundColor: c.selectedTint, borderWidth: 2, borderColor: c.selectedEdge });
  });
  it('the number reads at 4.5 : 1 or more on both', async () => {
    const { reactionPillStyle } = await import('./painter-coach');
    for (const mine of [false, true]) {
      const s = reactionPillStyle(mine, t);
      expect(contrastRatio(s.count.color as string, s.face.backgroundColor as string)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
