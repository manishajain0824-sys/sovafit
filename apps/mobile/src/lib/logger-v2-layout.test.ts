import { describe, expect, it } from 'vitest';
import { logLayoutFor } from './log-layout-logic';
import { COMPACT_HEIGHT, V2_MAX_WIDTH, isCompact, loggerV2Layout } from './logger-v2-layout';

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
