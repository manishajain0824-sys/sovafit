import { describe, expect, it } from 'vitest';
import { fitCardWidth } from './recap-layout';

// The trail card's picture band is 0.6 × its width; the words and numbers under it keep their size.
describe('fitCardWidth', () => {
  it('keeps the widest card until it has been measured', () => {
    expect(fitCardWidth({ maxWidth: 340, minWidth: 220, available: 500, measured: null })).toBe(340);
  });
  it('keeps the widest card when it already fits', () => {
    expect(fitCardWidth({ maxWidth: 340, minWidth: 220, available: 700, measured: { width: 340, height: 600 } })).toBe(340);
  });
  it('narrows the card so the whole card fits the space above the buttons', () => {
    // 600 tall at 340: 204 picture + 396 words. 540 of room leaves 144 for the picture: 240 wide.
    const w = fitCardWidth({ maxWidth: 340, minWidth: 200, available: 540, measured: { width: 340, height: 600 } });
    expect(w).toBe(240);
    expect(w * 0.6 + 396).toBeLessThanOrEqual(540);
  });
  it('never goes below the smallest width (large text then scrolls)', () => {
    expect(fitCardWidth({ maxWidth: 340, minWidth: 220, available: 300, measured: { width: 340, height: 900 } })).toBe(220);
  });
  it('waits for a real size', () => {
    expect(fitCardWidth({ maxWidth: 340, minWidth: 220, available: 0, measured: { width: 340, height: 600 } })).toBe(340);
  });
});
