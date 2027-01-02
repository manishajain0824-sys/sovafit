import { describe, expect, it } from 'vitest';
import { serifLineHeight as other } from './serif-line';
import { serifLineHeight as android } from './serif-line.android';

describe('serif line height', () => {
  it('Android leaves room for the descender (Playfair is 1.333 of the size tall)', () => {
    expect(android(30, 33)).toBeGreaterThanOrEqual(30 * 1.333);
  });
  it('never makes a line smaller', () => {
    expect(android(20, 40)).toBe(40);
  });
  it('iPhone is unchanged', () => {
    expect(other(30, 33)).toBe(33);
  });
});
