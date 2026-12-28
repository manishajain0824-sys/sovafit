import { describe, expect, it } from 'vitest';
import { legendSwatch, perBoxWidth, stepDotSize, stepLayout, STEP_NUMBER_MAX_SCALE, addPillLargeStyle, buttonLabelFit, compareBars, composerDirection, isLargeText, isStackedRows, keepSetTogether, keepTogether, ringWordsMaxScale, stackedFill, stackWhenLarge, STACK_ROWS_SCALE, SUMMARY_MAX_SCALE, summaryRing, LARGE_TEXT_SCALE, TITLE_MAX_SCALE, wrapWhenLarge } from './large-text';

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

describe('Workout Summary size rules', () => {
  it('stacks the exercise rows from font scale 1.1, just below and at it', () => {
    expect(STACK_ROWS_SCALE).toBe(1.1);
    for (const s of [0.85, 1, 1.09]) expect(isStackedRows(s)).toBe(false);
    for (const s of [1.1, 1.12, 1.35, 1.5, 2.6]) expect(isStackedRows(s)).toBe(true);
    expect(isStackedRows(NaN)).toBe(false);
  });
  it('stacks the rows no later than large text starts', () => {
    expect(STACK_ROWS_SCALE).toBeLessThan(LARGE_TEXT_SCALE);
  });
  it('keeps the ring as today below 1.5 and 170 px from 1.5', () => {
    expect(summaryRing(false)).toEqual({ size: 92, stroke: 9 });
    expect(summaryRing(true).size).toBe(170);
    expect(summaryRing(true).stroke).toBeCloseTo(16.6, 1);
  });
  it('ring words never grow below large text and stop at 1.8 from it', () => {
    expect(ringWordsMaxScale(false)).toBe(1);
    expect(ringWordsMaxScale(true)).toBe(1.8);
  });
  it('Total load bars are as today below large text, and x1.5 from it', () => {
    expect(compareBars(false)).toEqual({ last: 34, now: 44, scale: 1 });
    expect(compareBars(true)).toEqual({ last: 51, now: 66, scale: 1.5 });
  });
  it('the summary text stops at 2.6', () => {
    expect(SUMMARY_MAX_SCALE).toBe(2.6);
  });
  it('keepTogether joins number and unit with a non-breaking space', () => {
    expect(keepTogether('12,480 lb')).toBe('12,480\u00A0lb');
    expect(keepTogether('Workout')).toBe('Workout');
  });
  it('keepSetTogether joins "50 lb" and "× 10" but leaves the break between them', () => {
    expect(keepSetTogether('Last 50 lb × 10')).toBe('Last 50\u00A0lb ×\u00A010');
    expect(keepSetTogether('Last 12 reps')).toBe('Last 12 reps');
    expect(keepSetTogether('Best 22.5 kg × 8')).toBe('Best 22.5\u00A0kg ×\u00A08');
  });
});

describe('legendSwatch: a chart legend\'s colour square grows with the words beside it', () => {
  it('is 12 pt at the standard text size and never smaller', () => {
    expect(legendSwatch(1)).toEqual({ width: 12, height: 12, borderRadius: 3 });
    expect(legendSwatch(0.85)).toEqual({ width: 12, height: 12, borderRadius: 3 });
  });
  it('follows the text size, so it is not a dot beside the largest text', () => {
    expect(legendSwatch(2)).toEqual({ width: 24, height: 24, borderRadius: 6 });
    expect(legendSwatch(3.1)).toEqual({ width: 37, height: 37, borderRadius: 9 });
  });
});

describe("a recipe step's number circle", () => {
  it('is 26 pt at the standard text size and smaller ones, as drawn', () => {
    expect(stepDotSize(1)).toEqual({ width: 26, height: 26, borderRadius: 13 });
    expect(stepDotSize(0.8)).toEqual({ width: 26, height: 26, borderRadius: 13 });
    expect(stepDotSize(Number.NaN)).toEqual({ width: 26, height: 26, borderRadius: 13 });
  });
  it('grows with the number up to twice its size, where the number stops growing too', () => {
    expect(STEP_NUMBER_MAX_SCALE).toBe(2);
    expect(stepDotSize(1.5)).toEqual({ width: 39, height: 39, borderRadius: 19.5 });
    expect(stepDotSize(2)).toEqual({ width: 52, height: 52, borderRadius: 26 });
    expect(stepDotSize(3.1)).toEqual({ width: 52, height: 52, borderRadius: 26 });
  });
});

describe('perBoxWidth', () => {
  it('is 96 at normal sizes, as drawn', () => {
    for (const scale of [1, 1.2, 1.5]) expect(perBoxWidth(scale)).toBe(96);
  });
  it('grows with the text so "100" stays whole at the largest size', () => {
    expect(perBoxWidth(2)).toBe(116);
    expect(perBoxWidth(3.1)).toBe(162);
  });
  it('stops growing past the largest size and survives a bad scale', () => {
    expect(perBoxWidth(10)).toBe(perBoxWidth(3.2));
    expect(perBoxWidth(Number.NaN)).toBe(96);
    expect(perBoxWidth(0)).toBe(96);
  });
});

describe('a recipe step: number beside its text, or above it at large text', () => {
  it('normal sizes: the number sits beside the step, exactly as drawn (nothing is overridden)', () => {
    for (const scale of [0.8, 1, 1.2, 1.49, Number.NaN]) expect(stepLayout(scale)).toBeNull();
  });
  it('from text scale 1.5 the number sits above its step, so the text gets the full width', () => {
    for (const scale of [1.5, 1.51, 2, 3.1]) {
      const l = stepLayout(scale);
      expect(l?.row).toEqual({ flexDirection: 'column', gap: 8 });
      // Beside the number the text fills the row (flex: 1); in a column that would squeeze its height to nothing.
      expect(l?.text).toEqual({ flex: 0, alignSelf: 'stretch', paddingTop: 0 });
    }
  });
  it('stacked steps stand further apart than a number from its own step, so each number reads with the step below it', () => {
    const l = stepLayout(2);
    expect(l?.list.gap).toBe(20);
    expect(l?.list.gap ?? 0).toBeGreaterThan(2 * (l?.row.gap ?? 99));
  });
});

describe("the coach recipe's step number (24 pt as drawn)", () => {
  it('uses the same growth from its own size', () => {
    expect(stepDotSize(1, 24)).toEqual({ width: 24, height: 24, borderRadius: 12 });
    expect(stepDotSize(0.8, 24)).toEqual({ width: 24, height: 24, borderRadius: 12 });
    expect(stepDotSize(1.5, 24)).toEqual({ width: 36, height: 36, borderRadius: 18 });
    expect(stepDotSize(3.1, 24)).toEqual({ width: 48, height: 48, borderRadius: 24 });
  });
});
