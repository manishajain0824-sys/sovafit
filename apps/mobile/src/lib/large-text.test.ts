import { describe, expect, it } from 'vitest';
import { addPillLargeStyle, buttonLabelFit, composerDirection, isLargeText, stackedFill, stackWhenLarge, LARGE_TEXT_SCALE, TITLE_MAX_SCALE, wrapWhenLarge } from './large-text';

describe('isLargeText', () => {
  it('is false at normal and moderately large sizes', () => {
    for (const s of [0.85, 1, 1.15, 1.3, 1.49]) expect(isLargeText(s)).toBe(false);
  });
  it('is true from the threshold up (accessibility sizes)', () => {
    expect(LARGE_TEXT_SCALE).toBe(1.5);
    for (const s of [1.5, 2, 2.35, 3.1]) expect(isLargeText(s)).toBe(true);
  });
  it('is false for bad values', () => {
    expect(isLargeText(NaN)).toBe(false);
    expect(isLargeText(Infinity)).toBe(false);
  });
});

describe('large-text layout helpers', () => {
  it('wrapWhenLarge wraps only at large text', () => {
    expect(wrapWhenLarge(false)).toEqual({});
    expect(wrapWhenLarge(true).flexWrap).toBe('wrap');
  });
  it('composerDirection stacks only at large text', () => {
    expect(composerDirection(false)).toBe('row');
    expect(composerDirection(true)).toBe('column');
  });
  it('caps titles above normal text scale', () => {
    expect(TITLE_MAX_SCALE).toBeGreaterThan(1);
    expect(TITLE_MAX_SCALE).toBeLessThan(LARGE_TEXT_SCALE);
  });
});

describe('large-text stacking helpers (B1)', () => {
  it('stackWhenLarge changes nothing at normal sizes and stacks left-aligned at large', () => {
    expect(stackWhenLarge(false)).toEqual({});
    expect(stackWhenLarge(true)).toEqual({ flexDirection: 'column', alignItems: 'flex-start' });
  });
  it('stackedFill releases a flex:1 child so it keeps its height in a stacked column', () => {
    expect(stackedFill(false)).toEqual({});
    expect(stackedFill(true)).toEqual({ flex: 0, alignSelf: 'stretch' });
  });
  it('addPillLargeStyle adds side room only at large text', () => {
    expect(addPillLargeStyle(false)).toEqual({});
    const s = addPillLargeStyle(true);
    expect(s.paddingHorizontal).toBeGreaterThan(18);
    expect(s.paddingVertical).toBeGreaterThan(0);
  });
  it('buttonLabelFit shrinks a one-word label to fit at large text, never a multi-word one, never at normal size', () => {
    expect(buttonLabelFit('Continue', false)).toEqual({});
    expect(buttonLabelFit('Continue', true)).toEqual({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 });
    expect(buttonLabelFit('Start workout', true)).toEqual({});
    expect(buttonLabelFit('  Done ', true).numberOfLines).toBe(1);
  });
});
