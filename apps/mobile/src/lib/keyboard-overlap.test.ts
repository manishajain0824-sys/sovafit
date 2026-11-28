import { describe, expect, it } from 'vitest';
import { bottomPad, keyboardOverlap } from './keyboard-overlap';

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

describe('bottomPad', () => {
  // iPhone 17: a 34 pt home indicator; the keyboard covers 336 pt of a full-height view.
  it('keeps a bottom bar clear of the home indicator while the keyboard is down', () => {
    expect(bottomPad(0, 34)).toBe(34);
  });
  it('sits the bar straight on the keyboard once it is up, with no home-indicator gap on top', () => {
    expect(bottomPad(336, 34)).toBe(336);
  });
  it('is just the keyboard overlap when there is no safe area to clear (a tab bar is below, or no home indicator)', () => {
    expect(bottomPad(0, 0)).toBe(0);
    expect(bottomPad(252, 0)).toBe(252);
  });
});
