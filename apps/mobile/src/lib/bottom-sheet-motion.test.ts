import { describe, expect, it } from 'vitest';
import {
  SHEET_CLOSE_DRAG,
  SHEET_ENTER_MS,
  SHEET_EXIT_MS,
  claimsSheetDrag,
  sheetBottomPad,
  sheetDragOffset,
  sheetDragRelease,
  sheetMotion,
  sheetReadyToEnter,
} from './bottom-sheet-motion';

describe('bottom sheet motion', () => {
  it('slides up in about 220 ms and leaves a little faster (UI rules: 200–250 ms ease-out)', () => {
    expect(SHEET_ENTER_MS).toBe(220);
    expect(SHEET_EXIT_MS).toBeLessThanOrEqual(SHEET_ENTER_MS);
    expect(SHEET_EXIT_MS).toBeGreaterThanOrEqual(150);
  });
  it('slides the sheet and fades the scrim by default', () => {
    expect(sheetMotion(false)).toEqual({ slide: true, fadeSheet: false });
  });
  it('with Reduce Motion only fades: no slide', () => {
    expect(sheetMotion(true)).toEqual({ slide: false, fadeSheet: true });
  });
  it('a floating card (iPad menu popover) only fades', () => {
    expect(sheetMotion(false, true)).toEqual({ slide: false, fadeSheet: true });
  });
});

describe('bottom sheet first open', () => {
  it('waits for the sheet to be measured, so it slides from its own height (no jump part way)', () => {
    expect(sheetReadyToEnter(false, null)).toBe(false);
    expect(sheetReadyToEnter(false, 320)).toBe(true);
  });
  it('a floating card has nothing to measure', () => {
    expect(sheetReadyToEnter(true, null)).toBe(true);
  });
});

describe('bottom sheet drag to dismiss', () => {
  it('claims a downward drag, not a tap, an upward or a sideways one', () => {
    expect(claimsSheetDrag(0, 12)).toBe(true);
    expect(claimsSheetDrag(0, 4)).toBe(false);
    expect(claimsSheetDrag(0, -20)).toBe(false);
    expect(claimsSheetDrag(30, 12)).toBe(false);
  });
  it('follows the finger downward only, and not at all with Reduce Motion', () => {
    expect(sheetDragOffset(40, false)).toBe(40);
    expect(sheetDragOffset(-30, false)).toBe(0);
    expect(sheetDragOffset(40, true)).toBe(0);
  });
  it('closes past the drag distance or on a fast flick down, else springs back', () => {
    expect(sheetDragRelease(SHEET_CLOSE_DRAG + 1, 0)).toBe('close');
    expect(sheetDragRelease(30, 1.5)).toBe('close');
    expect(sheetDragRelease(30, 0.2)).toBe('stay');
    expect(sheetDragRelease(-200, -2)).toBe('stay');
  });
});

describe('bottom sheet bottom padding', () => {
  it('is the home-indicator inset plus any extra gap', () => {
    expect(sheetBottomPad(34)).toBe(34);
    expect(sheetBottomPad(34, { extra: 16 })).toBe(50);
  });
  it('never drops below the minimum (phones without a home indicator)', () => {
    expect(sheetBottomPad(0, { min: 16 })).toBe(16);
    expect(sheetBottomPad(34, { min: 16 })).toBe(34);
    expect(sheetBottomPad(0, { min: 24, extra: 8 })).toBe(24);
  });
  it('treats a negative inset as none', () => {
    expect(sheetBottomPad(-5)).toBe(0);
  });
});
