import { describe, expect, it } from 'vitest';
import { logLayoutFor } from './log-layout-logic';
import { COMPACT_HEIGHT, PHONE_BOX, V2_MAX_WIDTH, IPAD_STRIP_SCALE, isCompact, loggerV2Layout, skipOnOwnRow, stripSizes } from './logger-v2-layout';

describe('loggerV2Layout', () => {
  it('iPhone SE is compact: 44 pt boxes, 20 pt numbers, a 12 pt gutter', () => {
    expect(isCompact(375, 667)).toBe(true);
    expect(loggerV2Layout(logLayoutFor(375, 667), 375, 667)).toMatchObject({ box: 44, number: 20, gutter: 12, split: false });
  });
  it('a regular phone: the logger sizes with slightly smaller boxes (coach, 8 Dec: a more compact Sets card)', () => {
    expect(isCompact(402, 874)).toBe(false);
    const base = logLayoutFor(402, 874);
    expect(loggerV2Layout(base, 402, 874)).toMatchObject({ box: PHONE_BOX, number: base.number, gutter: base.gutter });
    expect(PHONE_BOX).toBeLessThan(base.box);
    expect(PHONE_BOX).toBeGreaterThanOrEqual(44);
  });
  it('an iPad keeps its bigger boxes', () => {
    const base = logLayoutFor(820, 1180);
    expect(loggerV2Layout(base, 820, 1180).box).toBe(base.box);
  });
  it('an iPad: one centred column, never wider than 560, never split', () => {
    for (const [w, h] of [
      [820, 1180],
      [1180, 820],
      [1366, 1024],
    ] as const) {
      const l = loggerV2Layout(logLayoutFor(w, h), w, h);
      expect(l.maxWidth).toBeLessThanOrEqual(V2_MAX_WIDTH);
      expect(l.split).toBe(false);
    }
  });
  it('a short window that is wide (iPad split view) is not compact', () => {
    expect(isCompact(700, COMPACT_HEIGHT - 1)).toBe(false);
  });
});

describe('stripSizes (a bigger current-exercise card, Luis; the approved mock-up)', () => {
  it('iPhone 17-class phones: a 112 pt card, a 74 pt photo and an 18 pt name', () => {
    expect(stripSizes(402, 874)).toMatchObject({ card: 112, thumb: 74, name: 18, tab: 86, tabWidth: 72 });
  });
  it('iPhone SE: an 84 pt card (20 pt taller, inside the ~31 pt measured spare, leaving 8 or more)', () => {
    const s = stripSizes(375, 667);
    expect(s).toMatchObject({ card: 84, thumb: 60, tab: 68, tabWidth: 68 });
    expect(31 - (s.card - 64)).toBeGreaterThanOrEqual(8);
  });
  it('an iPad scales the phone in proportion, with moderate type', () => {
    const phone = stripSizes(402, 874);
    const ipad = stripSizes(820, 1180);
    for (const k of ['card', 'thumb', 'tab', 'tabWidth'] as const) expect(ipad[k] / phone[k]).toBeCloseTo(IPAD_STRIP_SCALE, 1);
    expect(ipad.name).toBeLessThanOrEqual(21);
  });
  it('the photo and the name fit inside the card everywhere', () => {
    for (const [w, h] of [
      [375, 667],
      [402, 874],
      [820, 1180],
      [1366, 1024],
    ] as const) {
      const s = stripSizes(w, h);
      expect(s.thumb).toBeLessThan(s.card);
      expect(s.nameLine * s.nameLines).toBeLessThanOrEqual(s.card - 16);
      expect(s.tab).toBeLessThan(s.card);
    }
  });
});

describe('skipOnOwnRow', () => {
  it('default and slightly larger text keep Skip between Prev and Next', () => {
    for (const compact of [true, false]) for (const s of [1, 1.1, 1.12]) expect(skipOnOwnRow(s, compact)).toBe(false);
  });
  it('a compact phone stacks from 1.2x, a big phone only at accessibility sizes', () => {
    expect(skipOnOwnRow(1.35, true)).toBe(true);
    expect(skipOnOwnRow(1.35, false)).toBe(false);
    expect(skipOnOwnRow(1.5, false)).toBe(true);
    expect(skipOnOwnRow(3.1, true)).toBe(true);
  });
  it('a bad scale never stacks', () => expect(skipOnOwnRow(NaN, true)).toBe(false));
});
