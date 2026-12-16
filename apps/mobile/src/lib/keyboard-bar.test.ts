import { describe, expect, it } from 'vitest';
import { fieldNeighbour, keyboardBarShown } from './keyboard-bar';

const phone = { width: 390, height: 844 };
const up = { window: phone, screen: phone, keyboardTop: 500, layerBottom: 844, focused: true };

describe('keyboardBarShown: the ‹ › Done bar above the number pad', () => {
  it('shows on iPhone and on Android while a box has the cursor and the keypad is up', () => {
    expect(keyboardBarShown({ ...up, os: 'ios' })).toBe(true);
    expect(keyboardBarShown({ ...up, os: 'android' })).toBe(true);
  });
  it('Android: shows even when the window is shorter than the screen (system bars left out)', () => {
    expect(keyboardBarShown({ ...up, os: 'android', window: { width: 390, height: 800 } })).toBe(true);
    expect(keyboardBarShown({ ...up, os: 'ios', window: { width: 390, height: 800 } })).toBe(false);
  });
  it('hides in a split-screen window (narrower than the screen) on both', () => {
    for (const os of ['ios', 'android']) expect(keyboardBarShown({ ...up, os, window: { width: 300, height: 844 } })).toBe(false);
  });
  it('hides with no keypad, no box focused, a keypad below the screen, or not measured yet', () => {
    for (const os of ['ios', 'android']) {
      expect(keyboardBarShown({ ...up, os, keyboardTop: null })).toBe(false);
      expect(keyboardBarShown({ ...up, os, focused: false })).toBe(false);
      expect(keyboardBarShown({ ...up, os, keyboardTop: 900 })).toBe(false);
      expect(keyboardBarShown({ ...up, os, layerBottom: null })).toBe(false);
    }
  });
  it('never on web', () => {
    expect(keyboardBarShown({ ...up, os: 'web' })).toBe(false);
  });
});

describe('fieldNeighbour: ‹ and › move between the page’s boxes in order', () => {
  const box = (page: number, order: number) => ({ page, order, id: `${page}.${order}` });
  // Registered out of order (a drop set added later), with another page's boxes mixed in.
  const fields = [box(0, 3), box(1, 0), box(0, 1), box(0, 2), box(1, 1), box(0, 0)];
  it('› goes to the next box on the same page, ‹ to the one before', () => {
    expect(fieldNeighbour(fields, box(0, 1), 1)?.id).toBe('0.2');
    expect(fieldNeighbour(fields, box(0, 1), -1)?.id).toBe('0.0');
  });
  it('stops at either end of the page (never jumps to another page)', () => {
    expect(fieldNeighbour(fields, box(0, 0), -1)).toBeNull();
    expect(fieldNeighbour(fields, box(0, 3), 1)).toBeNull();
    expect(fieldNeighbour(fields, box(1, 1), 1)).toBeNull();
    expect(fieldNeighbour(fields, box(1, 1), -1)?.id).toBe('1.0');
  });
  it('a box no longer on the page has no neighbours', () => {
    expect(fieldNeighbour(fields, box(0, 9), 1)).toBeNull();
  });
});
