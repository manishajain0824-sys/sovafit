import { describe, expect, it } from 'vitest';
import { REVEAL_TOP_MARGIN, revealDelta } from './keyboard-reveal';

describe('one scroll for a focused box (LG2)', () => {
  const viewTop = 100;
  it('does not move a box whose row and next row are already above the bar (the tap lands where the finger is)', () => {
    expect(revealDelta({ focusTop: 300, bottom: 420, viewTop, limit: 450 })).toBe(0);
  });
  it('scrolls once by exactly what the bar covers', () => {
    expect(revealDelta({ focusTop: 500, bottom: 640, viewTop, limit: 450 })).toBe(190);
  });
  it('never pushes the focused box above the page top', () => {
    expect(revealDelta({ focusTop: 160, bottom: 900, viewTop, limit: 450 })).toBe(160 - viewTop - REVEAL_TOP_MARGIN);
  });
  it('brings a box hidden above the top back down', () => {
    expect(revealDelta({ focusTop: 40, bottom: 120, viewTop, limit: 450 })).toBe(40 - viewTop - REVEAL_TOP_MARGIN);
  });
});
