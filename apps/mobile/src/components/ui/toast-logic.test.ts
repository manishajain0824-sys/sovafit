import { describe, expect, it } from 'vitest';
import { TOAST_FADE_IN_MS, TOAST_FADE_OUT_MS, toastBottom, toastFade } from './toast-logic';

describe('toast motion and place (audit D1)', () => {
  it('fades out in 150 ms instead of vanishing', () => {
    expect(TOAST_FADE_OUT_MS).toBe(150);
    expect(toastFade(false)).toEqual({ inMs: TOAST_FADE_IN_MS, outMs: 150 });
  });
  it('Reduce Motion: no fades, it just appears and goes', () => {
    expect(toastFade(true)).toEqual({ inMs: 0, outMs: 0 });
  });
  it('floats 16 pt above the tab bar or a pinned footer (they already clear the home indicator)', () => {
    expect(toastBottom({ inTabs: true, hasFooter: false, bottomInset: 34 })).toBe(16);
    expect(toastBottom({ inTabs: false, hasFooter: true, bottomInset: 34 })).toBe(16);
  });
  it('on a screen without either, it also clears the home indicator', () => {
    expect(toastBottom({ inTabs: false, hasFooter: false, bottomInset: 34 })).toBe(50);
    expect(toastBottom({ inTabs: false, hasFooter: false, bottomInset: 0 })).toBe(16);
  });
});
