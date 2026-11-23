import { describe, expect, it } from 'vitest';
import { keyboardOverlap } from './keyboard-overlap';

describe('keyboardOverlap', () => {
  // iPhone 18 Pro: 874 pt tall; the keyboard's top at 538.
  it('pads a view under a header by what the keyboard covers, wherever the view starts', () => {
    // The chat column inside the Coach tab: starts below the safe area, the header and a banner, ends above the tab bar.
    expect(keyboardOverlap(180, 610, 538)).toBe(252);
    // The same view starting at the top of the window: the same answer (RN's own KeyboardAvoidingView differs here).
    expect(keyboardOverlap(0, 790, 538)).toBe(252);
  });
  it('is never negative', () => {
    expect(keyboardOverlap(100, 300, 538)).toBe(0);
  });
  it('is zero once the keyboard is gone (its top at the bottom of the screen)', () => {
    expect(keyboardOverlap(180, 610, 874)).toBe(0);
  });
});
