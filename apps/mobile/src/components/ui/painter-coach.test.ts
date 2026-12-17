import { describe, expect, it, vi } from 'vitest';
import { cardLevels, colors, contrastRatio, shadow } from '@caltracker/design-tokens';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));
const { bigButtonStyle, bubbleStyle, sendButtonStyle, switchStyle } = await import('./painter-coach');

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
  it('bubbles: theirs on the card with the edge hairline, both with a 1 px border', () => {
    expect(bubbleStyle(false, t)).toMatchObject({ backgroundColor: c.card, borderColor: cardLevels[t].edge, borderWidth: 1, borderBottomLeftRadius: 6 });
    expect(bubbleStyle(true, t)).toMatchObject({ borderWidth: 1, borderBottomRightRadius: 6 });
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
