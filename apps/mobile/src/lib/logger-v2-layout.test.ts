import { describe, expect, it } from 'vitest';
import { logLayoutFor } from './log-layout-logic';
import { COMPACT_HEIGHT, V2_MAX_WIDTH, isCompact, loggerV2Layout, stripSizes } from './logger-v2-layout';

describe('loggerV2Layout', () => {
  it('iPhone SE is compact: 44 pt boxes, 20 pt numbers, a 12 pt gutter', () => {
    expect(isCompact(375, 667)).toBe(true);
    expect(loggerV2Layout(logLayoutFor(375, 667), 375, 667)).toMatchObject({ box: 44, number: 20, gutter: 12, split: false });
  });
  it('a regular phone keeps the logger sizes', () => {
    expect(isCompact(402, 874)).toBe(false);
    const base = logLayoutFor(402, 874);
    expect(loggerV2Layout(base, 402, 874)).toMatchObject({ box: base.box, number: base.number, gutter: base.gutter });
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

describe('stripSizes (a bigger current-exercise card, Luis)', () => {
  // Spare room under the Sets card with 3 sets + Drop set / Add set (round-3 device review): SE ~31 pt, iPhone 17 ~44 pt.
  const OLD = { se: 64, phone: 76 };
  it('iPhone SE grows by no more than 16 pt, so 3 sets + Drop / Add still fit without scrolling', () => {
    const s = stripSizes(375, 667);
    expect(s.card - OLD.se).toBeGreaterThan(0);
    expect(s.card - OLD.se).toBeLessThanOrEqual(16);
  });
  it('a regular phone grows by no more than 24 pt (of its ~44 pt spare)', () => {
    const s = stripSizes(402, 874);
    expect(s.card - OLD.phone).toBeGreaterThan(0);
    expect(s.card - OLD.phone).toBeLessThanOrEqual(24);
  });
  it('an iPad is larger again, the photo fits the card and the type stays moderate', () => {
    for (const [w, h] of [
      [375, 667],
      [402, 874],
      [820, 1180],
    ] as const) {
      const s = stripSizes(w, h);
      expect(s.thumb).toBeLessThanOrEqual(s.card - 24);
      expect(s.name).toBeLessThanOrEqual(21);
      expect(s.nameLine * 2).toBeLessThanOrEqual(s.card - 16);
      // The tabs keep about the same share of the card (the old strip: 0.82 to 0.84).
      expect(s.tab / s.card).toBeGreaterThan(0.78);
      expect(s.tab / s.card).toBeLessThan(0.86);
    }
    expect(stripSizes(820, 1180).card).toBeGreaterThan(stripSizes(402, 874).card);
  });
});
