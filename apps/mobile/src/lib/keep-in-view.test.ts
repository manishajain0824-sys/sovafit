import { describe, expect, it } from 'vitest';
import { scrollToShow } from './keep-in-view';

describe('scrollToShow', () => {
  it('does not scroll when the box already sits above the keyboard', () => {
    expect(scrollToShow({ top: 100, bottom: 160, viewport: 700, keyboard: 300 })).toBe(0);
  });

  it('scrolls just enough to lift the box above the keyboard, with a small gap', () => {
    // Visible above the pad: 700 - 300 = 400. The box ends at 520, so 520 + 12 - 400 = 132.
    expect(scrollToShow({ top: 460, bottom: 520, viewport: 700, keyboard: 300 })).toBe(132);
  });

  it('never scrolls the top of the box out of view when the space is smaller than the box', () => {
    expect(scrollToShow({ top: 460, bottom: 700, viewport: 500, keyboard: 300 })).toBe(448);
  });

  it('does nothing before the sizes are known, and without a keyboard still keeps the box in view', () => {
    expect(scrollToShow({ top: 460, bottom: 520, viewport: 0, keyboard: 300 })).toBe(0);
    expect(scrollToShow({ top: 460, bottom: 520, viewport: 400, keyboard: 0 })).toBe(132);
  });
});
