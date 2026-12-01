import { describe, expect, it } from 'vitest';
import { offsetAfterKeyboard } from './logger-v2-scroll';

describe('offsetAfterKeyboard', () => {
  it('goes back to where the page was before the keypad', () => {
    expect(offsetAfterKeyboard(0, 180, 300)).toBe(0);
    expect(offsetAfterKeyboard(40, 220, 300)).toBe(40);
  });
  it('never past the end of the page', () => {
    expect(offsetAfterKeyboard(500, 220, 120)).toBe(120);
  });
  it('nothing to do when already there', () => {
    expect(offsetAfterKeyboard(0, 0, 300)).toBeNull();
    expect(offsetAfterKeyboard(40, 40.4, 300)).toBeNull();
  });
  it('no position saved (the keypad was already up): the top', () => {
    expect(offsetAfterKeyboard(null, 90, 300)).toBe(0);
  });
});
