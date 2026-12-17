import { cardLevels, colors } from '@caltracker/design-tokens';
import { describe, expect, it, vi } from 'vitest';
import { journeyDotStyle, listCardStyle, pinBadgeStyle, updatingChipStyle } from './painter-body';

vi.mock('@/theme/fonts', () => ({ fontFamilyFor: (f: string, w: number) => `${f}-${w}` }));

describe.each(['light', 'dark'] as const)('painter body helpers (%s)', (scheme) => {
  it('pin badge is primary with on-primary text and grows (no fixed width)', () => {
    const p = pinBadgeStyle(scheme);
    expect(p.box.backgroundColor).toBe(colors[scheme].primary);
    expect(p.text.color).toBe(colors[scheme].onPrimary);
    expect(p.box).not.toHaveProperty('width');
    expect(p.box).not.toHaveProperty('height');
  });
  it('journey dots: reached = primary, ahead = track + edge', () => {
    expect(journeyDotStyle(true, scheme, 12).backgroundColor).toBe(colors[scheme].primary);
    const ahead = journeyDotStyle(false, scheme, 12);
    expect(ahead.backgroundColor).toBe(colors[scheme].track);
    expect(ahead.borderColor).toBe(cardLevels[scheme].edge);
    expect(ahead.width).toBe(12);
  });
  it('updating chip is a neutral capsule that can grow', () => {
    const c = updatingChipStyle(scheme);
    expect(c.box.backgroundColor).toBe(colors[scheme].track);
    expect(c.box).not.toHaveProperty('height');
  });
});

it('list card keeps rows tight and has no fixed height', () => {
  expect(listCardStyle.gap).toBe(0);
  expect(listCardStyle.paddingVertical).toBe(0);
  expect(listCardStyle).not.toHaveProperty('height');
});
