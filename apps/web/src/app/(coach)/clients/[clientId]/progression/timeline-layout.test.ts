import { describe, expect, it } from 'vitest';
import { timelineColumns, timelineDot, timelineStyle } from './timeline-layout';

describe('timelineColumns', () => {
  it('fills the row for a short program, wrapping to 6 per row on a phone', () => {
    expect(timelineColumns(4)).toEqual({ phone: 4, wide: 4 });
    expect(timelineColumns(6)).toEqual({ phone: 6, wide: 6 });
    expect(timelineColumns(8)).toEqual({ phone: 4, wide: 8 });
    expect(timelineColumns(12)).toEqual({ phone: 6, wide: 12 });
  });
  it('wraps a long program into even rows of at most 12', () => {
    expect(timelineColumns(16)).toEqual({ phone: 6, wide: 8 });
    expect(timelineColumns(24)).toEqual({ phone: 6, wide: 12 });
    expect(timelineColumns(26).wide).toBeLessThanOrEqual(12);
  });
});

describe('timelineDot', () => {
  it('grows for few columns, stays 32 at 12 and never exceeds 48', () => {
    expect(timelineDot(12, 380)).toBe(32);
    expect(timelineDot(8, 380)).toBe(39);
    expect(timelineDot(4, 380)).toBe(48);
    expect(timelineDot(1, 380)).toBe(48);
  });
  it('is exposed as custom properties', () => {
    expect(timelineStyle(12)).toMatchObject({ '--wk-cols-phone': 6, '--wk-cols': 12, '--wk-dot': '32px' });
  });
});
